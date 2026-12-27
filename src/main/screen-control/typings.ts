// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What text was typed so far in one step, and where. Whoever thinks may take
// what underlines a text for a mistake in it, or not see that it is there, and
// type it a second time: that waits for the user's click. A field is known by its
// place, whatever it is called, as two rows may have one name; by its name only
// where a place is not known, or is another since something was scrolled.

import type { Point } from '../screen/coordinates';
import { plain } from '../voice/words';
import { asTyped, type Press } from './presses';
import { isSamePlace, placeIn } from './same-place';

/** `isSaid`: whoever thinks said that it goes there; otherwise that is where the last click was. */
interface Typed {
  text: string;
  target: string;
  at: Point | null;
  isSaid: boolean;
  window: string;
}

function isSameField(one: Typed, other: Typed): boolean {
  if (one.window !== other.window) return false;
  if (one.at && other.at && isSamePlace(one.at, other.at)) return true;
  const isKnown = one.at !== null && other.at !== null && one.isSaid && other.isSaid;
  return !isKnown && one.target === other.target;
}

const typedBy = (text: string, { target, into, after, window: { id, area } }: Press): Typed => ({ text: asTyped(text), target: plain(target), at: placeIn(area, into ?? after), isSaid: into !== undefined, window: id });
const TAKES_AWAY = new Set(['backspace', 'delete']);

export class Typings {
  #all: Typed[] = [];
  /** All that the field holds was chosen, or is gone: what is typed now is there once. */
  #isAnew = false;

  isAgain(press: Press): boolean {
    if (press.act.act !== 'type' || this.#isAnew) return false;
    const now = typedBy(press.act.text, press);
    return this.#all.some((each) => each.text === now.text && isSameField(each, now));
  }

  /** It was done, or some of it. */
  done(press: Press): void {
    const { act } = press;
    if (act.act === 'type') {
      const now = typedBy(act.text, press);
      if (this.#isAnew) this.#all = this.#all.filter((each) => !isSameField(each, now));
      this.#all.push(now);
    }
    if (act.act === 'scroll') this.#all = this.#all.map((each) => ({ ...each, at: null }));
    this.#isAnew = act.act === 'keys' && ((act.keys.key === 'a' && act.keys.with.includes('main')) || (this.#isAnew && TAKES_AWAY.has(act.keys.key)));
  }

  /** Something came in between: what was chosen may not be any more. */
  forget(): void {
    this.#isAnew = false;
  }
}
