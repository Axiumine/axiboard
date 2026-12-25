// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text goes where the keyboard is, and whoever thinks says where that should
// be. Unless it was just put there, that is two acts: a click in that place, and
// then the text, each with its own checks, its own question and its own place in
// the count. The window is looked at again in between, and nothing is written
// where the system says that the keyboard is in no field.

import type { HandAct } from '../hands/acts';
import { plain } from '../voice/words';
import type { Meant } from './caution';
import type { Next } from './next-act';
import { asTyped, FIELDS } from './presses';
import { placesOf } from './same-place';

export type Proposed = Extract<Next, { is: 'act' }>;

/** Whoever thinks never says a place twice to the point. In points of the screen. */
const NEAR = 48;

/** The same place under the same name. */
function isThere(one: Pick<Meant, 'act' | 'target'>, other: Pick<Meant, 'act' | 'target'>): boolean {
  const [at, to] = [one, other].map(({ act }) => placesOf(act).at(0));
  return at !== undefined && to !== undefined && plain(one.target) === plain(other.target) && Math.max(Math.abs(at.x - to.x), Math.abs(at.y - to.y)) <= NEAR;
}

interface Typed { text: string; target: string }

export class Writing {
  /** The text that waits for its click to be done. */
  #waits: { click: HandAct; text: Proposed } | null = null;
  #next: Proposed | null = null;
  /** The text whose click was done. */
  #after: HandAct | null = null;
  /** The click that put the keyboard where it is. */
  #click: Meant | null = null;
  /** The text that was typed last, with nothing done since that may have taken it away. */
  #typed: Typed | null = null;

  /** The text is in that place already, and would be there twice: whoever thinks may take what underlines it for a mistake in it. */
  isAgain({ act, target }: Proposed): boolean {
    return act.act === 'type' && this.#typed?.text === asTyped(act.text) && this.#typed.target === plain(target);
  }

  /** What comes first of a proposal: all of it, or the click before its text. */
  first(proposed: Proposed): Proposed {
    const { into, target } = proposed;
    if (!into || (this.#click && isThere(this.#click, { act: into, target }))) return proposed;
    this.#waits = { click: into, text: proposed };
    return { is: 'act', name: 'click', act: into, target };
  }

  /** The text whose click was just done, once. */
  take(): Proposed | null {
    const text = this.#next;
    this.#next = null;
    this.#after = text?.act ?? this.#after;
    return text;
  }

  done(meant: Meant): void {
    if (this.#waits?.click === meant.act) this.#next = this.#waits.text;
    this.#typed = this.#typedBy(meant);
    if (meant.name === 'click') this.#click = meant;
    else if (meant.act.act !== 'type' && meant.act.act !== 'keys') this.#click = null;
  }

  #typedBy({ act, target }: Meant): Typed | null {
    if (act.act === 'type') return { text: asTyped(act.text), target: plain(target) };
    return act.act === 'click' && this.#typed?.target === plain(target) ? this.#typed : null;
  }

  /** Something came in between, and the keyboard may be anywhere. */
  forget(): void {
    this.#next = null;
    this.#click = null;
  }

  /** Its click was done, and the system says that the keyboard is in no field. */
  isAstray({ act, things }: Meant): boolean {
    return act === this.#after && things.some(thing => thing !== null && !FIELDS.has(thing.role));
  }
}
