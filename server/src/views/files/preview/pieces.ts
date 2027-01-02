// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text written a piece at a time and looked at in between: it is kept in its pieces, as one string would be copied
// whole at every look, and a long one would take minutes.

export class Pieces {
  private readonly held: string[] = [];

  /** How many pieces there are: where the next one goes. */
  get count(): number {
    return this.held.length;
  }

  add(piece: string): void {
    if (piece) this.held.push(piece);
  }

  endsWith(mark: string): boolean {
    return this.held.at(-1)?.endsWith(mark) ?? false;
  }

  /** Takes the spaces and new lines off the end. */
  trimEnd(): void {
    for (let last = this.held.pop(); last !== undefined; last = this.held.pop()) {
      const kept = last.trimEnd();
      if (kept === '') continue;
      this.held.push(kept);
      return;
    }
  }

  /** Takes out what was added from the piece `from` on, as one text. */
  take(from = 0): string {
    return this.held.splice(from).join('');
  }
}
