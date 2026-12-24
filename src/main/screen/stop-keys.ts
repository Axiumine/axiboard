// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that stop all that has to do with the screen, whichever program the
// user is in: what is drawn goes, and no session may look any more. They are
// taken from the other programs only while there is something to stop, so they
// must do no harm when they are pressed a moment too late: with Ctrl+Alt,
// Backspace may end the whole session of an X server, and with ⌥⌘ it deletes
// for good in the Finder. Nor may they write a letter, as AltGr does.

import type { GlobalShortcut } from 'electron';

const KEYS = 'Control+Shift+Backspace';

interface StopKeysDeps {
  platform: string;
  shortcuts: Pick<GlobalShortcut, 'register' | 'unregister'>;
  pressed: () => void;
}

export class StopKeys {
  private readonly deps: StopKeysDeps;
  private until = 0;
  private isHeld = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(deps: StopKeysDeps) {
    this.deps = deps;
  }

  /** The keys as the user reads them; null when another program has them, and they would do nothing here. */
  get name(): string | null {
    const wasHeld = this.isHeld;
    if (!this.hold()) return null;
    if (!wasHeld) this.release();
    return this.deps.platform === 'darwin' ? '⌃⇧⌫' : 'Ctrl+Shift+Backspace';
  }

  /** Holds them this long from now, or longer when they already were to be. */
  holdFor(ms: number): void {
    this.until = Math.max(this.until, Date.now() + ms);
    this.hold();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.release(); }, this.until - Date.now());
  }

  release(): void {
    clearTimeout(this.timer);
    this.until = 0;
    if (this.isHeld) this.deps.shortcuts.unregister(KEYS);
    this.isHeld = false;
  }

  private hold(): boolean {
    this.isHeld ||= this.deps.shortcuts.register(KEYS, this.deps.pressed);
    return this.isHeld;
  }
}
