// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The imports the user is being shown: only what was shown is written, by the token of its preview. The latest are kept.

import { Refusal } from '../session-control-messages';

const KEPT = 5;

export class KeptPlans<Plan> {
  readonly #plans = new Map<string, Plan>();
  readonly #newId: () => string;

  constructor(newId: () => string) {
    this.#newId = newId;
  }

  keep(plan: Plan): string {
    const token = this.#newId();
    this.#plans.set(token, plan);
    const [oldest] = this.#plans.keys();
    if (this.#plans.size > KEPT && oldest !== undefined) this.#plans.delete(oldest);
    return token;
  }

  /** The plan of a preview, once. */
  take(token: string): Plan {
    const plan = this.#plans.get(token);
    if (plan === undefined) throw new Refusal('Choose what to import again: what was shown is not kept any more.');
    this.#plans.delete(token);
    return plan;
  }
}
