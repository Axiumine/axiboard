// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stretches of a control between its pauses. All that is asked or done in
// one takes its signal, and ends with it; what comes after a pause begins with
// a new picture, and never with what was found out before.

import { CANCELLED, refuse } from '../session-control-messages';

export class Going {
  readonly #ends: AbortSignal;
  readonly #isGoing: () => boolean;
  #stretch = new AbortController();
  #wake: () => void = () => {};

  /** `ends`: the user stopped it. */
  constructor(ends: AbortSignal, isGoing: () => boolean) {
    this.#ends = ends;
    this.#isGoing = isGoing;
    ends.addEventListener(
      'abort',
      () => {
        this.#wake();
      },
      { once: true },
    );
  }

  /** The signal of the stretch there is, once there is one. A stop ends the call. */
  async next(): Promise<AbortSignal> {
    while (!this.#ends.aborted && !this.#isGoing())
      await new Promise<void>((go) => {
        this.#wake = go;
      });
    if (this.#ends.aborted) refuse(CANCELLED);
    if (this.#stretch.signal.aborted) this.#stretch = new AbortController();
    return AbortSignal.any([this.#ends, this.#stretch.signal]);
  }

  /** The plan was paused, or goes on. */
  follow(): void {
    if (this.#isGoing()) this.#wake();
    else this.#stretch.abort();
  }
}
