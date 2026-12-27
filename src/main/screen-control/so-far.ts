// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one control has done so far, for all that goes by it: how often it did
// it, whether anything changed in the window, where that left the keyboard, and
// what the user is asked about before it is done again.

import type { ControlWarning } from '../../common/ipc/screen-control-api';
import type { HandAct } from '../hands/acts';
import type { StepRisk } from '../manage/step-risk';
import type { Shot } from '../screen/shots';
import type { Caution, Doubt, Meant } from './caution';
import { Changes } from './changes';
import { Count } from './limits';
import type { Next } from './next-act';
import { Writing } from './writing';

export class SoFar {
  readonly count = new Count();
  readonly writing = new Writing();
  readonly #caution: Caution;
  readonly #changes: Changes;
  /** The windows in whose fields without a name the user said that it may write, with the title each had: another page of a browser has another one. */
  readonly #writable = new Map<string, string>();

  /** `caution`: what is known of the step from one try to the next. */
  constructor(caution: Caution) {
    this.#caution = caution;
    this.#changes = new Changes(this.count, caution);
  }

  /** The window after what was done last. */
  see(now: Shot): void {
    this.#changes.see(now);
  }

  /** Null when it does not wait for the user's click. */
  asks(meant: Meant, marks: readonly StepRisk[]): Doubt | null {
    const { id, title } = meant.window;
    // What is there now is not what the user was shown, and that yes does not come back with the title.
    if (this.#writable.get(id) !== title) this.#writable.delete(id);
    return this.#caution.asks(meant, marks, { isStill: this.#changes.isStill, warns: this.#warnsOf(meant.act), mayWrite: this.#writable.has(id) });
  }

  /** `before`: the window right before it. */
  done(meant: Meant, before: Shot): void {
    this.count.done(meant.act);
    this.#caution.done(meant);
    this.writing.done(meant);
    this.#changes.done(meant.act, before);
    if (meant.yes?.includes('unnamed')) this.#writable.set(meant.window.id, meant.window.title);
  }

  /** It waits, or goes to another app; false when it did so often, and nothing changed. */
  mayWait(next: Next, before: Shot): boolean {
    this.forget();
    if (next.is === 'go-to') this.#caution.startAnew();
    if (this.count.isSame(next)) {
      this.count.moved();
      return false;
    }
    this.count.done(next);
    this.#changes.done(null, before);
    return true;
  }

  /** Something came in between: what was true right after the last act may not be any more. */
  forget(): void {
    this.#caution.forget();
    this.writing.forget();
  }

  /** The user was at it, or had it wait. */
  paused(): void {
    this.forget();
    this.#caution.startAnew();
    this.#writable.clear();
  }

  /** Nothing comes of it, as far as the pictures tell. */
  #warnsOf(act: HandAct): ControlWarning[] {
    if (act.act === 'scroll') return this.#changes.isStuck ? ['still'] : [];
    return this.count.isSame(act) ? ['same'] : [];
  }
}
