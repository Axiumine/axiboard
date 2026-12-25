// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was pressed so far in one step. Whoever thinks sees the window as it is,
// and an export or a message that was sent may leave no trace in it: they would
// do it again, and again. So a button, a menu item or a key that was pressed
// before, with something else in between, waits for the user's click. One after
// the other it may be what the step asks for, as in "press Next three times",
// but not where it may not come back: then the second time waits already. Enter
// and Space do again what they did when no other text was typed since: with
// another one it is the next row, or the next message.

import type { ActName } from '../hands/acts';
import type { Thing } from '../hands/hands';
import type { SeenWindow } from '../screen/eyes';
import { plain } from '../voice/words';
import type { Used } from './file-managers';

/** A click, or Enter or Space, in this window. */
export interface Press extends Used { name: ActName; window: Pick<SeenWindow, 'id' | 'app'> }

/** What text is written in, as a Mac calls it. */
export const FIELDS: ReadonlySet<string> = new Set(['textfield', 'textarea', 'combobox']);
/** A text, whatever spaces are around it and in it. */
export const asTyped = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** What one more click only chooses, opens or puts the keyboard in, as a Mac calls it. Whatever is not known may do more. */
const CHOSEN = new Set([...FIELDS, 'menubaritem', 'radiobutton', 'row', 'cell']);
/** What has a name of its own; that of what holds others says nothing of what is in it. */
const NAMED = new Set(['button', 'menuitem', 'menubutton', 'popupbutton', 'checkbox', 'link', ...FIELDS]);

const isIn = (roles: ReadonlySet<string>) => (thing: Thing | null): boolean => thing !== null && roles.has(thing.role);
/** One more click on a row chooses it, one with the right button opens its menu, and in a field the space is a letter. */
function isHarmless({ name, act, things }: Press): boolean {
  if (act.act === 'keys') return act.keys.key === 'space' && things.every(isIn(FIELDS));
  return name === 'right-click' || (name === 'click' && things.every(isIn(CHOSEN)));
}

/** `text`: what was typed last, before it. */
interface Pressed { names: ReadonlySet<string>; window: Press['window']; text: string }

/** What whoever thinks calls it, and what the system does. */
function namesOf({ target, things }: Press): Set<string> {
  const said = things.flatMap(thing => (thing && NAMED.has(thing.role) ? [thing.name] : []));
  return new Set([target, ...said].map(plain).filter(Boolean));
}

export class Presses {
  readonly #all: Pressed[] = [];
  /** The one that was done right before. */
  #last: Pressed | null = null;
  /** What was typed last, since the last key that was pressed. */
  #text = '';

  /** `mayNotComeBack`: it may send, pay or delete something, in whichever window of that program: a new message has one of its own. */
  isAgain(press: Press, mayNotComeBack: boolean): boolean {
    if (isHarmless(press)) return false;
    const those = this.#those(press, mayNotComeBack);
    if (press.act.act === 'keys') return those.length > 0 && ['', those.at(-1)?.text].includes(this.#text);
    return those.some(each => mayNotComeBack || each !== this.#last);
  }

  done(press: Press): void {
    const isKey = press.act.act === 'keys';
    if (isHarmless(press)) {
      this.forget();
      return;
    }
    // One after the other they are one.
    if (!isKey && this.#last && this.#those(press, false).includes(this.#last)) return;
    this.#last = { names: namesOf(press), window: press.window, text: this.#text };
    this.#all.push(this.#last);
    if (isKey) this.#text = '';
  }

  typed(text: string): void {
    this.#text = asTyped(text);
    this.forget();
  }

  /** Something else was done, or came in between. */
  forget(): void {
    this.#last = null;
  }

  #those(press: Press, inAnyWindow: boolean): Pressed[] {
    const names = [...namesOf(press)];
    return this.#all.filter(({ names: had, window: { id, app } }) => app === press.window.app && (inAnyWindow || id === press.window.id) && names.some(name => had.has(name)));
  }
}
