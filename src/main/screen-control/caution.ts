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
// and so does what was pressed or typed before in the same step (presses.ts,
// typings.ts), what one click too many presses twice, and a text where the system
// says that nothing is written: a space there presses what has the keyboard.
// Where the system says that it is a field, and has no name for it, one yes is for
// all of those of that window: a sheet has nothing else.

import type { ControlWarning } from '../../common/ipc/screen-control-api';
import { present } from '../../common/present';
import type { ActName } from '../hands/acts';
import { isCopy, isPaste, type Keys } from '../hands/keys';
import type { Lasting } from '../manage/risk-words';
import { LASTING, type StepRisk } from '../manage/step-risk';
import { plain } from '../voice/words';
import { leadsTo } from './button-words';
import { mayOpen } from './file-managers';
import type { Before } from './next-act';
import { FIELDS, Presses, PRESSES, type Press } from './presses';
import { Typings } from './typings';

/** An act that is about to be done. `things`: what the system says is at each of its places, or has the keyboard; null where it does not say. */
export type Meant = Press;
/** Why it waits for the user's click: what it may lead to as far as its names say, and what else there is to know of it. */
export interface Doubt {
  may: Lasting[];
  warns: ControlWarning[];
}
/**
 * `isStill`: what was done last changed nothing in the window. `warns`: what is known of it besides, from what was done so
 * far. `mayWrite`: the user said yes to the fields without a name of this window.
 */
export interface Seen {
  isStill: boolean;
  warns: ControlWarning[];
  mayWrite: boolean;
}

const TAKES_AWAY = new Set(['delete', 'backspace']);
/** What does what it says at the first click, as a Mac calls it. */
const AT_ONCE = new Set(['button', 'menuitem', 'menubaritem', 'menubutton', 'popupbutton']);
/** What text is written in. A cell takes it as a field does. */
const WRITTEN_IN = new Set([...FIELDS, 'cell']);
const PASTES = /\b(?:paste|incolla)\b/;

const namesOf = ({ target, things }: Meant): string[] => [target, ...things.map((thing) => thing?.name ?? '')];
const isKey = ({ act }: Meant, isIt: (keys: Keys) => boolean): boolean => act.act === 'keys' && isIt(act.keys);
const isPress = (meant: Meant): boolean => meant.act.act === 'click' || isKey(meant, ({ key }) => PRESSES.has(key));
const isEnter = (meant: Meant): boolean => isKey(meant, ({ key }) => key === 'enter');
/** The system is sure that it gives a file its new name, and nothing else. */
const isNaming = (meant: Meant): boolean => meant.inFiles === 'name' && isEnter(meant);
const isKnown = ({ things }: Meant): boolean => things.every((thing) => Boolean(thing?.name && thing.role));
const isField = ({ things }: Meant): boolean => things.every((thing) => thing !== null && WRITTEN_IN.has(thing.role));
/** The system says that it is a field, and not which one. */
const isUnnamedText = (meant: Meant): boolean => meant.act.act === 'type' && isField(meant) && !isKnown(meant);

/** What it takes away is somewhere else once it is pasted. */
const isCutting = (meant: Meant): boolean => isKey(meant, ({ with: held, key }) => key === 'x' && held.includes('main'));
export const isCopying = (meant: Meant): boolean => isKey(meant, isCopy);
/** Marked with every kind: whatever is there, the step has its click for it. */
export const isForAll = (marks: readonly StepRisk[]): boolean => LASTING.every((kind) => marks.includes(kind));

/** By the keys, or by what a menu or a button is called. */
export const isPasting = (meant: Meant): boolean => isKey(meant, isPaste) || (isPress(meant) && namesOf(meant).some((name) => PASTES.test(plain(name))));

export class Caution {
  readonly before: Before[] = [];
  /** The kinds of what was cut short, and may have been done. */
  readonly #cut = new Set<Lasting>();
  readonly #presses = new Presses();
  readonly #typings = new Typings();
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
    this.#typings.forget();
  }

  /** Whatever is pressed next is not the same thing going on: the user was at it, or it was in another app. */
  startAnew(): void {
    this.forget();
    this.#presses.forget();
  }

  done(meant: Meant): void {
    this.#last = meant.name;
    if (isCopying(meant)) this.#hasCut = isCutting(meant);
    for (const kind of this.#mayDo(meant)) this.#cut.delete(kind);
    this.#pressed(meant);
  }

  #pressed(meant: Meant): void {
    this.#typings.done(meant);
    if (meant.act.act === 'type') this.#presses.typed(meant.act.text);
    else if (isNaming(meant)) this.#presses.forget();
    else this.#presses.done(meant);
  }

  /** It was begun, and nobody knows how far it came. */
  cutShort(meant: Meant): void {
    this.#pressed(meant);
    this.startAnew();
    for (const kind of this.#mayDo(meant)) this.#cut.add(kind);
  }

  /** Null when it does not wait. */
  asks(meant: Meant, marks: readonly StepRisk[], seen: Seen): Doubt | null {
    const may = [...new Set(this.#mayDo(meant))];
    const isBlind = !isForAll(marks) && !(seen.mayWrite && isUnnamedText(meant)) && this.#isBlind(meant);
    const warns = [...this.#warnsOf(meant, seen), ...(isBlind && isUnnamedText(meant) ? ['unnamed' as const] : [])];
    const isAsked = isBlind || warns.length > 0 || may.some((kind) => this.#cut.has(kind)) || this.#kindsOf(meant).some((kind) => !marks.includes(kind));
    return isAsked ? { may, warns } : null;
  }

  #warnsOf(meant: Meant, { isStill, warns }: Seen): ControlWarning[] {
    const isIn = (roles: ReadonlySet<string>): boolean => meant.things.some((thing) => thing !== null && roles.has(thing.role));
    const isAgain = !isNaming(meant) && this.#presses.isAgain(meant, { mayNotComeBack: this.#kindsOf(meant).length > 0, isStill });
    return [
      ...(mayOpen(meant) ? ['opens' as const] : []),
      ...(meant.name === 'double-click' && isIn(AT_ONCE) ? ['twice' as const] : []),
      ...(meant.act.act === 'type' && meant.things.some((thing) => thing !== null && !WRITTEN_IN.has(thing.role)) ? ['no-field' as const] : []),
      // One of the two says it.
      ...(isAgain || this.#typings.isAgain(meant) ? ['again' as const] : warns),
    ];
  }

  /** It presses or drops something, or begins to write somewhere, and the system does not say what is there. A click in a field only puts the keyboard there. */
  #isBlind(meant: Meant): boolean {
    if (isKnown(meant) || isNaming(meant) || (meant.name === 'click' && isField(meant))) return false;
    return isPress(meant) || meant.act.act === 'drag' || (meant.act.act === 'type' && this.#last !== 'type');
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
