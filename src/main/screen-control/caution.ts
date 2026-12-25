// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one step has done so far, and what the user is asked about before it is
// done. An act that may delete, move, overwrite or publish something, in a step
// that was not marked with that, waits for a click, which is for that act alone.
// So does one that was cut short and may have been done already: nobody can
// tell, and it is not done a second time on its own. And so does whatever may
// press something where the system does not say what is there: whoever thinks
// may call it anything, and the user judges the picture. A mark is no yes to
// another kind of act, so only a step marked with all of them goes without. But
// what may open a file always waits, as it may start a program nobody approved,
// and so does what was pressed before in the same step (presses.ts).

import { present } from '../../common/present';
import type { ActName } from '../hands/acts';
import { isCopy, isPaste, type Keys } from '../hands/keys';
import type { Lasting } from '../manage/risk-words';
import { LASTING, type StepRisk } from '../manage/step-risk';
import { plain } from '../voice/words';
import { leadsTo } from './button-words';
import { mayOpen } from './file-managers';
import type { Before } from './next-act';
import { Presses, type Press } from './presses';

/** An act that is about to be done. `things`: what the system says is at each of its places, or has the keyboard; null where it does not say. */
export type Meant = Press;
/** Why it waits for the user's click: what it may lead to as far as its names say, whether it may open a file, and whether it was pressed before. */
export interface Doubt { may: Lasting[]; opens: boolean; again: boolean }

const TAKES_AWAY = new Set(['delete', 'backspace']);
/** What presses what has the keyboard. */
const PRESSES = new Set(['enter', 'space']);
const PASTES = /\b(?:paste|incolla)\b/;

const namesOf = ({ target, things }: Meant): string[] => [target, ...things.map(thing => thing?.name ?? '')];
const isKey = ({ act }: Meant, isIt: (keys: Keys) => boolean): boolean => act.act === 'keys' && isIt(act.keys);
const isPress = (meant: Meant): boolean => meant.act.act === 'click' || isKey(meant, ({ key }) => PRESSES.has(key));
const isEnter = (meant: Meant): boolean => isKey(meant, ({ key }) => key === 'enter');
/** The system is sure that it gives a file its new name, and nothing else. */
const isNaming = (meant: Meant): boolean => meant.inFiles === 'name' && isEnter(meant);
const isKnown = ({ things }: Meant): boolean => things.every(thing => Boolean(thing?.name && thing.role));

/** What it takes away is somewhere else once it is pasted. */
const isCutting = (meant: Meant): boolean => isKey(meant, ({ with: held, key }) => key === 'x' && held.includes('main'));
export const isCopying = (meant: Meant): boolean => isKey(meant, isCopy);
/** Marked with every kind: whatever is there, the step has its click for it. */
export const isForAll = (marks: readonly StepRisk[]): boolean => LASTING.every(kind => marks.includes(kind));

/** By the keys, or by what a menu or a button is called. */
export const isPasting = (meant: Meant): boolean => isKey(meant, isPaste) || (isPress(meant) && namesOf(meant).some(name => PASTES.test(plain(name))));

export class Caution {
  readonly before: Before[] = [];
  /** The kinds of what was cut short, and may have been done. */
  readonly #cut = new Set<Lasting>();
  readonly #presses = new Presses();
  #last: ActName | null = null;
  /** What was copied last was cut. */
  #hasCut = false;

  note(what: string, how: string): void {
    this.before.push({ what, how });
  }

  /** More is known of what was done last. */
  amend(how: string): void {
    this.note(present(this.before.pop(), 'what was done last').what, how);
  }

  /** Something came in between: what was true right after the last act may not be any more. */
  forget(): void {
    this.#last = null;
    this.#presses.forget();
  }

  done(meant: Meant): void {
    this.#last = meant.name;
    if (isCopying(meant)) this.#hasCut = isCutting(meant);
    for (const kind of this.#mayDo(meant)) this.#cut.delete(kind);
    this.#pressed(meant);
  }

  #pressed(meant: Meant): void {
    if (meant.act.act === 'type') this.#presses.typed(meant.act.text);
    else if (isPress(meant) && !isNaming(meant)) this.#presses.done(meant);
    else this.#presses.forget();
  }

  /** It was begun, and nobody knows how far it came. */
  cutShort(meant: Meant): void {
    this.#pressed(meant);
    this.forget();
    for (const kind of this.#mayDo(meant)) this.#cut.add(kind);
  }

  /** Null when it does not wait. */
  asks(meant: Meant, marks: readonly StepRisk[]): Doubt | null {
    const may = [...new Set(this.#mayDo(meant))];
    const opens = mayOpen(meant);
    const again = isPress(meant) && !isNaming(meant) && this.#presses.isAgain(meant, this.#kindsOf(meant).length > 0);
    const isAsked = opens || again || may.some(kind => this.#cut.has(kind)) || this.#kindsOf(meant).some(kind => !marks.includes(kind)) || (!isForAll(marks) && this.#isBlind(meant));
    return isAsked ? { may, opens, again } : null;
  }

  /** It presses or drops something, or begins to write somewhere, and the system does not say what is there. */
  #isBlind(meant: Meant): boolean {
    return !isKnown(meant) && !isNaming(meant) && (isPress(meant) || meant.act.act === 'drag' || (meant.act.act === 'type' && this.#last !== 'type'));
  }

  /** What only scrolls does nothing to what it is over. */
  #kindsOf(meant: Meant): Lasting[] {
    if (meant.act.act === 'scroll') return [];
    const found = new Set(namesOf(meant).flatMap(leadsTo));
    if (meant.act.act === 'drag' || this.#movesFiles(meant)) found.add('moves');
    // In a text it takes a letter away, and in a list what is chosen there: only right after something was typed is it surely the first.
    if (this.#last !== 'type' && isKey(meant, ({ key }) => TAKES_AWAY.has(key))) found.add('deletes');
    return [...found];
  }

  /** Files that were cut, or that are pasted with ⌥ held in Finder, leave where they were. */
  #movesFiles(meant: Meant): boolean {
    return meant.inFiles !== null && meant.inFiles !== 'name' && isPasting(meant) && (this.#hasCut || isKey(meant, ({ with: held }) => held.includes('alt')));
  }

  /** Enter as well may send what is in a field; among files there is nobody to send it to. */
  #mayDo(meant: Meant): Lasting[] {
    return isEnter(meant) && !mayOpen(meant) && !isNaming(meant) ? [...this.#kindsOf(meant), 'publishes'] : this.#kindsOf(meant);
  }
}
