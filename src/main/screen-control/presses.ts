// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was pressed so far in one step. Whoever thinks sees the window as it is,
// and an export or a message that was sent may leave no trace in it: they would
// do it again, and again. So a button, a menu item or a key that was pressed
// before, with something else in between, waits for the user's click. One after
// the other it may be what the step asks for, as in "press Next three times":
// that goes on while the window changes each time, up to the fourth, but not
// where it may not come back, as then the second time waits already. Enter and
// Space do again what they did when no other text was typed since: with another
// one it is the next row, or the next message.

import type { ActName, HandAct } from '../hands/acts';
import type { Thing } from '../hands/hands';
import type { Point } from '../screen/coordinates';
import type { SeenWindow } from '../screen/eyes';
import { plain } from '../voice/words';
import type { Used } from './file-managers';
import { isSamePlace, placeIn } from './same-place';

/** An act in this window. `into`: a click in the place a text goes to; `after`: the last click before it, where nobody says that place. */
export interface Press extends Used { name: ActName; window: Pick<SeenWindow, 'id' | 'app' | 'area'>; into?: HandAct; after?: HandAct }

/** What text is written in, as a Mac calls it. */
export const FIELDS: ReadonlySet<string> = new Set(['textfield', 'textarea', 'combobox']);
/** A text, whatever spaces are around it and in it. */
export const asTyped = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** What one more click only chooses, opens or puts the keyboard in, as a Mac calls it. Whatever is not known may do more. */
const CHOSEN = new Set([...FIELDS, 'menubaritem', 'radiobutton', 'row', 'cell']);
/** What has a name of its own; that of what holds others says nothing of what is in it. */
const NAMED = new Set(['button', 'menuitem', 'menubutton', 'popupbutton', 'checkbox', 'link', ...FIELDS]);
/** What presses what has the keyboard. */
export const PRESSES: ReadonlySet<string> = new Set(['enter', 'space']);
/** With ⌘ or Ctrl held, these change only the text they are in, or nothing. */
const IN_A_TEXT = new Set(['a', 'c', 'x', 'v', 'z']);
/** One after the other, so often without a question. */
const MOST_IN_A_ROW = 3;

const isIn = (roles: ReadonlySet<string>) => (thing: Thing | null): boolean => thing !== null && roles.has(thing.role);
const isKey = ({ act }: Press): boolean => act.act === 'keys' && PRESSES.has(act.keys.key);
/** The keys of a shortcut, as one name, or ''. */
const shortcutOf = ({ act }: Press): string => (act.act === 'keys' && act.keys.with.includes('main') && !IN_A_TEXT.has(act.keys.key) ? [...act.keys.with, act.keys.key].join('+') : '');
/** What it makes is a window of its own: the next one is pressed in that. */
const isInAnyWindow = (press: Press): boolean => shortcutOf(press) === 'main+n';

/** One more click on a row chooses it, one with the right button opens its menu, and in a field the space is a letter. */
function isHarmless({ name, act, things }: Press): boolean {
  if (act.act === 'keys') return act.keys.key === 'space' && things.every(isIn(FIELDS));
  return name === 'right-click' || (name === 'click' && things.every(isIn(CHOSEN)));
}
const isCounted = (press: Press): boolean => (press.act.act === 'click' || isKey(press) || shortcutOf(press) !== '') && !isHarmless(press);

/** `text`: what was typed last, before it. `times`: so often one after the other. */
interface Pressed { names: Set<string>; window: Press['window']; at: Point | null; text: string; times: number }

/** What whoever thinks calls it, and what the system does; a shortcut does the same whatever has the keyboard. */
function namesOf(press: Press): string[] {
  const shortcut = shortcutOf(press);
  if (shortcut) return [shortcut];
  const said = press.things.flatMap(thing => (thing && NAMED.has(thing.role) ? [thing.name] : []));
  return [press.target, ...said].map(plain).filter(Boolean);
}

export class Presses {
  readonly #all: Pressed[] = [];
  /** The one that was done right before. */
  #last: Pressed | null = null;
  /** What was typed last, since the last key that was pressed. */
  #text = '';

  /**
   * `mayNotComeBack`: it may send, pay or delete something, in whichever window of that program: a new message has one of its own.
   * `isStill`: what was done last changed nothing in the window.
   */
  isAgain(press: Press, { mayNotComeBack, isStill }: { mayNotComeBack: boolean; isStill: boolean }): boolean {
    if (!isCounted(press)) return false;
    const those = this.#those(press, mayNotComeBack || isInAnyWindow(press));
    if (isKey(press)) return those.length > 0 && ['', those.at(-1)?.text].includes(this.#text);
    return those.some(each => mayNotComeBack || isStill || each !== this.#last || each.times >= MOST_IN_A_ROW);
  }

  done(press: Press): void {
    if (!isCounted(press)) {
      this.forget();
      return;
    }
    const names = namesOf(press);
    const isInARow = !isKey(press) && this.#last !== null && this.#those(press, isInAnyWindow(press)).includes(this.#last);
    if (this.#last && isInARow) {
      this.#last.times += 1;
      for (const name of names) this.#last.names.add(name);
      return;
    }
    this.#last = { names: new Set(names), window: press.window, at: placeIn(press.window.area, press.act), text: this.#text, times: 1 };
    this.#all.push(this.#last);
    if (isKey(press)) this.#text = '';
  }

  typed(text: string): void {
    this.#text = asTyped(text);
    this.forget();
  }

  /** Something else was done, or came in between. */
  forget(): void {
    this.#last = null;
  }

  /** By its name; and by its place, where the system gives it none and whoever thinks may call it anything. */
  #those(press: Press, inAnyWindow: boolean): Pressed[] {
    const [names, at] = [namesOf(press), press.things.some(thing => thing?.name) ? null : placeIn(press.window.area, press.act)];
    return this.#all.filter(({ names: had, at: was, window: { id, app } }) => {
      const isHere = id === press.window.id;
      const isInReach = isHere || (inAnyWindow && app === press.window.app);
      return (isInReach && names.some(name => had.has(name))) || (isHere && at !== null && was !== null && isSamePlace(at, was));
    });
  }
}
