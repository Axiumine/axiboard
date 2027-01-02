// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// emitter.ts — the few events of the board's objects, outside React.
export class Emitter<T> {
  readonly #listeners = new Set<(value: T) => void>();

  on = (listener: (value: T) => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  emit(value: T): void {
    for (const listener of this.#listeners) listener(value);
  }
}
