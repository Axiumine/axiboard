// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the window of the voice comes by itself, and when it goes again. It
// comes for what the user must read: a question, a list to choose from, what
// was not understood or not done. A command that was done needs no window. One
// that came by itself goes a moment after there is nothing left to answer,
// unless the user went into it: it is theirs then.

import type { VoiceTurn } from '../../common/ipc/voice-api';

export interface PresenceWindow {
  isOpen(): boolean;
  isFocused(): boolean;
  showInactive(): void;
  close(): void;
}

/** What there is to see: the last thing said, and the question or the plan that waits, by an id that changes with it. */
export interface ToSee { last: VoiceTurn | undefined; waits: string | null }

/** "Done." is read in this time. */
const DONE_MS = 4000;
/** And why something was not done, in this. */
const TROUBLE_MS = 10_000;

const NEEDS_READING = new Set<VoiceTurn['state']>(['asks', 'failed', 'unknown']);

export class Presence {
  readonly #window: PresenceWindow;
  #cameByItself = false;
  #waited: string | null = null;
  #read = '';
  #timer: NodeJS.Timeout | undefined;

  constructor(window: PresenceWindow) {
    this.#window = window;
  }

  follow({ last, waits }: ToSee): void {
    clearTimeout(this.#timer);
    if (this.#isNew(last, waits)) this.show();
    if (!this.#cameByItself || waits || !last || last.state === 'asks' || last.state === 'working') return;
    this.#timer = setTimeout(() => {
      if (!this.#window.isFocused()) this.#window.close();
    }, last.state === 'done' ? DONE_MS : TROUBLE_MS);
  }

  /** In front of the user, by itself. */
  show(): void {
    if (!this.#window.isOpen()) this.#cameByItself = true;
    this.#window.showInactive();
  }

  /** The user opened it, or went into it: it stays until they close it. */
  isTheirs(): void {
    this.#cameByItself = false;
    clearTimeout(this.#timer);
  }

  closed(): void {
    this.isTheirs();
  }

  /** Something to read that was not shown yet: a window the user closed does not come back for the same thing. */
  #isNew(last: VoiceTurn | undefined, waits: string | null): boolean {
    const isNewWait = waits !== null && waits !== this.#waited;
    this.#waited = waits;
    const read = last && NEEDS_READING.has(last.state) ? `${last.id} ${last.state}` : '';
    const isNewRead = read !== '' && read !== this.#read;
    if (read) this.#read = read;
    return isNewWait || isNewRead;
  }
}
