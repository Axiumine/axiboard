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

/** How often it is looked whether there still is: a yes ends by itself, and nobody tells. */
const LOOK_AGAIN_MS = 1000;

interface StopKeysDeps {
  platform: string;
  shortcuts: Pick<GlobalShortcut, 'register' | 'unregister'>;
  pressed: () => void;
  /** Whether there is anything to stop: something drawn, a yes that lasts, a question for one. */
  isNeeded: () => boolean;
}

export class StopKeys {
  private readonly deps: StopKeysDeps;
  private isHeld = false;
  private watch: NodeJS.Timeout | undefined;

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

  /** There may be something to stop now, or nothing any more: they are held for as long as there is, and no longer. */
  follow(): void {
    clearInterval(this.watch);
    if (this.deps.isNeeded()) {
      this.hold();
      this.watch = setInterval(() => {
        this.follow();
      }, LOOK_AGAIN_MS);
      this.watch.unref();
    } else this.release();
  }

  private release(): void {
    if (this.isHeld) this.deps.shortcuts.unregister(KEYS);
    this.isHeld = false;
  }

  private hold(): boolean {
    this.isHeld ||= this.deps.shortcuts.register(KEYS, this.deps.pressed);
    return this.isHeld;
  }
}
