// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nobody in front of the microphone, where the system does not say so by
// itself: a screen that is locked (Linux), a sign that is out of sight. It is
// asked for as long as the microphone is open, and then until it is over. With
// the microphone closed and nobody away, nothing is asked.

export interface AwayWatchDeps {
  isAway: () => Promise<boolean>;
  everyMs: number;
  /** They went away, or are back. */
  onChange: (isAway: boolean) => void;
}

export class AwayWatch {
  private readonly deps: AwayWatchDeps;
  private isOpen = false;
  private isAway = false;
  private isOver = false;
  private next: NodeJS.Timeout | undefined;

  constructor(deps: AwayWatchDeps) {
    this.deps = deps;
  }

  /** The microphone was opened, or closed. One that opens is told again of who is still away. */
  follow(isOpen: boolean): void {
    this.isOpen = isOpen;
    if (isOpen) this.isAway = false;
    this.askLater();
  }

  stop(): void {
    this.isOver = true;
    clearTimeout(this.next);
  }

  private askLater(): void {
    if (this.next !== undefined || !(this.isOpen || this.isAway)) return;
    this.next = setTimeout(() => {
      void this.ask();
    }, this.deps.everyMs);
  }

  private async ask(): Promise<void> {
    const isAway = (this.isOpen || this.isAway) && (await this.deps.isAway());
    if (this.isOver) return;
    this.next = undefined;
    if (isAway !== this.isAway) {
      this.isAway = isAway;
      this.deps.onChange(isAway);
    }
    this.askLater();
  }
}
