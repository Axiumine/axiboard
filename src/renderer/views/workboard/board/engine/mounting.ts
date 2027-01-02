// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// mounting.ts — which elements are drawn as DOM: those in sight, with a margin, so that panning inside it changes nothing.
// When many come or go at once (a jump, a zoom either way) they do a few at a frame.
import { encloses, grown } from '../../../../../../shared/src/workboard/geometry';
import type { Box } from '../../../../../../shared/src/workboard/types';

const ADDED_AT_ONCE = 80;
const TAKEN_AT_ONCE = 200;

export interface MountingDeps {
  /** The ids of what touches a box. */
  near: (box: Box) => readonly string[];
  /** Told when the mounted ids changed. */
  changed: () => void;
}

export class Mounting {
  readonly #deps: MountingDeps;
  readonly ids = new Set<string>();
  #area: Box | null = null;
  #wanted = new Set<string>();
  #frame = 0;
  /** Drawn whatever is in sight: what is being written in, or dragged. */
  pinned: ReadonlySet<string> = new Set();
  /** Under a quarter of the size nothing is drawn as DOM: overview.ts draws it all. */
  isOverview = false;

  constructor(deps: MountingDeps) {
    this.#deps = deps;
  }

  /** Whether all that is wanted is there. */
  get isSettled(): boolean {
    return this.#frame === 0;
  }

  /** With `force`, the elements or the pins changed; without, only the view did. */
  update(view: Box, force = false): void {
    if (!force && this.#area && encloses(this.#area, view) && this.#area[2] < view[2] * 4) return;
    this.#area = grown(view, Math.max(view[2], view[3]) * 0.25);
    this.#wanted = new Set([...(this.isOverview ? [] : this.#deps.near(this.#area)), ...this.pinned]);
    // What was in one piece before stays in one piece: a change of the board is not spread over frames.
    this.#step(force);
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #step(force = false): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    const toAdd = [...this.#wanted].filter((id) => !this.ids.has(id));
    const toTake = [...this.ids].filter((id) => !this.#wanted.has(id));
    const added = toAdd.slice(0, ADDED_AT_ONCE);
    const taken = toTake.slice(0, TAKEN_AT_ONCE);
    for (const id of added) this.ids.add(id);
    for (const id of taken) this.ids.delete(id);
    if (force || added.length > 0 || taken.length > 0) this.#deps.changed();
    if (added.length < toAdd.length || taken.length < toTake.length) this.#frame = requestAnimationFrame(() => this.#step());
  }
}
