// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A screen that is locked, where the system does not say so by itself (Linux):
// it is asked for as long as the microphone is open, and then until the screen
// is unlocked. With the microphone closed and nobody away, nothing is asked.

export interface LockWatchDeps {
  isLocked: () => Promise<boolean>;
  /** The screen was locked, or unlocked. */
  onChange: (isLocked: boolean) => void;
}

const EVERY_MS = 5000;

export class LockWatch {
  private readonly deps: LockWatchDeps;
  private isOpen = false;
  private isLocked = false;
  private isOver = false;
  private next: NodeJS.Timeout | undefined;

  constructor(deps: LockWatchDeps) {
    this.deps = deps;
  }

  /** The microphone was opened, or closed. */
  follow(isOpen: boolean): void {
    this.isOpen = isOpen;
    this.askLater();
  }

  stop(): void {
    this.isOver = true;
    clearTimeout(this.next);
  }

  private askLater(): void {
    if (this.next !== undefined || !(this.isOpen || this.isLocked)) return;
    this.next = setTimeout(() => { void this.ask(); }, EVERY_MS);
  }

  private async ask(): Promise<void> {
    const isLocked = (this.isOpen || this.isLocked) && await this.deps.isLocked();
    if (this.isOver) return;
    this.next = undefined;
    if (isLocked !== this.isLocked) {
      this.isLocked = isLocked;
      this.deps.onChange(isLocked);
    }
    this.askLater();
  }
}
