// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one step has done so far, and what the user is asked about before it is
// done. An act that may delete, move, overwrite or publish something, in a step
// that was not marked with that, waits for a click, which is for that act alone.
// So does one that was cut short and may have been done already: nobody can
// tell, and it is not done a second time on its own.

import type { ActName, HandAct } from '../hands/acts';
import type { Thing } from '../hands/hands';
import { isCopy, isPaste } from '../hands/keys';
import type { Lasting } from '../manage/risk-words';
import type { StepRisk } from '../manage/step-risk';
import { plain } from '../voice/words';
import { leadsTo } from './button-words';
import type { Before } from './next-act';

/** An act that is about to be done, on what the system says is there where it says anything. */
export interface Meant { name: ActName; act: HandAct; target: string; things: readonly Thing[] }

const TAKES_AWAY = new Set(['delete', 'backspace']);
const PASTES = /^(?:paste|incolla)\b/;

const namesOf = ({ target, things }: Meant): string[] => [target, ...things.map(({ name }) => name)];
const isKey = ({ act }: Meant, isIt: (keys: Extract<HandAct, { act: 'keys' }>['keys']) => boolean): boolean => act.act === 'keys' && isIt(act.keys);

export class Caution {
  readonly before: Before[] = [];
  /** The kinds of what was cut short, and may have been done. */
  readonly #cut = new Set<Lasting>();
  #last: ActName | null = null;
  #copiedIn: string | null = null;

  note(what: string, how: string): void {
    this.before.push({ what, how });
  }

  /** Something came in between: what was true right after the last act may not be any more. */
  forget(): void {
    this.#last = null;
    this.#copiedIn = null;
  }

  done(meant: Meant, app: string): void {
    this.#last = meant.name;
    if (isKey(meant, isCopy)) this.#copiedIn = app;
    for (const kind of this.#mayDo(meant)) this.#cut.delete(kind);
  }

  /** It was begun, and nobody knows how far it came. */
  cutShort(meant: Meant): void {
    this.forget();
    for (const kind of this.#mayDo(meant)) this.#cut.add(kind);
  }

  /** What the user copied is theirs: only what was copied here, in the same app and with nothing in between, is pasted. */
  mayPaste(meant: Meant, app: string): boolean {
    const isPasting = isKey(meant, isPaste) || (meant.act.act === 'click' && namesOf(meant).some(name => PASTES.test(plain(name))));
    return !isPasting || this.#copiedIn === app;
  }

  /** Whether it waits for the user's click. */
  asks(meant: Meant, marks: readonly StepRisk[]): boolean {
    return this.#mayDo(meant).some(kind => this.#cut.has(kind)) || this.#kindsOf(meant).some(kind => !marks.includes(kind));
  }

  /** What only scrolls does nothing to what it is over. */
  #kindsOf(meant: Meant): Lasting[] {
    if (meant.act.act === 'scroll') return [];
    const found = new Set(namesOf(meant).flatMap(leadsTo));
    if (meant.act.act === 'drag') found.add('moves');
    // In a text it takes a letter away, and in a list what is chosen there: only right after something was typed is it surely the first.
    if (this.#last !== 'type' && isKey(meant, ({ key }) => TAKES_AWAY.has(key))) found.add('deletes');
    return [...found];
  }

  /** Enter as well may send what is in a field. */
  #mayDo(meant: Meant): Lasting[] {
    return isKey(meant, ({ key }) => key === 'enter') ? [...this.#kindsOf(meant), 'publishes'] : this.#kindsOf(meant);
  }
}
