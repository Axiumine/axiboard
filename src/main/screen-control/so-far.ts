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

  /** `caution`: what is known of the step from one try to the next. */
  constructor(caution: Caution) {
    this.#caution = caution;
    this.#changes = new Changes(this.count, caution);
  }

  /** The window after what was done last. */
  see(now: Shot): void { this.#changes.see(now); }

  /** Null when it does not wait for the user's click. */
  asks(meant: Meant, marks: readonly StepRisk[]): Doubt | null {
    return this.#caution.asks(meant, marks, { isStill: this.#changes.isStill, warns: this.#warnsOf(meant.act) });
  }

  /** `before`: the window right before it. */
  done(meant: Meant, before: Shot): void {
    this.count.done(meant.act);
    this.#caution.done(meant);
    this.writing.done(meant);
    this.#changes.done(meant.act, before);
  }

  /** It waits, or goes to another app; false when it did so often, and nothing changed. */
  mayWait(next: Next, before: Shot): boolean {
    this.forget();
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

  /** Nothing comes of it, as far as the pictures tell. */
  #warnsOf(act: HandAct): ControlWarning[] {
    if (act.act === 'scroll') return this.#changes.isStuck ? ['still'] : [];
    return this.count.isSame(act) ? ['same'] : [];
  }
}
