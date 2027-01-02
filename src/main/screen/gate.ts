// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What holds for everyone who looks at the screen, or draws on it. Nothing is
// seen when it is turned off in the settings, while the screen is locked or with
// a password manager on it. The user says yes first, then unlocks it where the
// system has a question of its own; either may take minutes, so all is checked
// again after each.
//
// A stop ends what is going on as well: the question that is open, the picture
// that is being taken, the drawing that is not there yet. What was begun before
// it never counts after it.
//
// The question of the system is one at a time, whoever looks: with two of them the
// card would show one code and the Mac another.

import { CANCELLED, refuse } from '../session-control-messages';
import type { Eyes, SeenWindow, Wanted } from './eyes';
import { notSeen, UNLOCK_BY_HAND, type WhyNotSeen } from './not-seen';
import { isPasswordManager } from './private-apps';
import { NotUnlocked } from './unlock';

/** What the user is asked with. `code`: what the question of the system will show; null when there will be none. */
export interface Asking {
  signal: AbortSignal;
  code: string | null;
}

/** Who looks, or draws. */
export interface Looker {
  /** Whose images they are. */
  id: string;
  /** What the user sees by a drawing; null for a session that has no name yet. */
  name: string | null;
  /** Ends the call unless the user lets them look. */
  allow(wanted: Wanted, asking: Asking): Promise<void>;
  /** Whether that yes still lasts. */
  mayStill(wanted: Wanted): boolean;
  /** The yes counts no more: the user did not unlock it. */
  takeBack(wanted: Wanted): void;
  /** It uses the mouse and the keyboard on what it sees. */
  acts?: true;
  /** The switch in the settings it is under, where it is not that of the sessions. */
  isOn?(): boolean;
}

interface GateDeps {
  eyes: Eyes;
  isOn: () => boolean;
  isLocked: () => Promise<boolean>;
}

/** Cancelled this often in a row, it is not asked again. */
const MOST_CANCELLED = 2;

const OFF: WhyNotSeen = ['Looking at the screen is turned off. The user can turn it on in Settings › Features.', 'Looking at the screen was turned off in Settings › Features › Screen.'];
const LOCKED = `The screen is locked, so nothing was looked at. ${UNLOCK_BY_HAND}`;
const NO_EYES = 'Axiboard cannot look at the screen on this system.';
const PRIVATE: WhyNotSeen = ['A password manager is on the screen, so nothing was looked at. The user has to close or hide it first.', 'A password manager is on the screen, so nothing was looked at. Close or hide it first.'];
const CLOSED: WhyNotSeen = [
  'The user cancelled the unlocking of the screen twice, so nobody looks at it now. Do not ask again: they can turn it off and on again in Settings › Features › Screen.',
  'You cancelled the unlocking of the screen twice, so nobody looks at it now. To be asked again, turn it off and on in Settings › Features › Screen.',
];

export class Gate {
  private readonly deps: GateDeps;
  private ending = new AbortController();
  private opening = 0;
  private cancelled = 0;
  /** Ends with the question of the system that is open, or that the user is being told of. */
  private unlocking: Promise<unknown> | null = null;

  constructor(deps: GateDeps) {
    this.deps = deps;
  }

  /** Whether the user is being asked, by Axiboard or by the system. */
  get isOpening(): boolean {
    return this.opening > 0;
  }

  /** Ends what is going on. */
  stop(): void {
    this.ending.abort();
    this.ending = new AbortController();
  }

  /** The user turned it off: once they turn it on again, they may be asked again. */
  reopen(): void {
    this.cancelled = 0;
  }

  /** Ends with the call, and with a stop. */
  signalFor(signal?: AbortSignal): AbortSignal {
    return signal ? AbortSignal.any([signal, this.ending.signal]) : this.ending.signal;
  }

  async check(looker: Looker, signal: AbortSignal): Promise<void> {
    if (!(looker.isOn ? looker.isOn() : this.deps.isOn())) notSeen(OFF);
    if (this.deps.eyes.sees === 'nothing') refuse(NO_EYES);
    if (await this.deps.isLocked()) refuse(LOCKED);
    if (signal.aborted) refuse(CANCELLED);
  }

  /** Has the user say yes, then what sees. */
  async open(looker: Looker, wanted: Wanted, signal: AbortSignal): Promise<void> {
    this.opening += 1;
    try {
      while (this.unlocking) await this.turn(looker, signal);
      if (this.cancelled >= MOST_CANCELLED) notSeen(CLOSED);
      const code = this.deps.eyes.unlockCode(wanted, looker.acts === true);
      const opened = this.ask(looker, wanted, { signal, code });
      if (code !== null)
        this.unlocking = opened
          .catch(() => {
            /* Whoever asked is told. */
          })
          .finally(() => {
            this.unlocking = null;
          });
      await opened;
    } finally {
      this.opening -= 1;
    }
  }

  /** The windows on the screen, when no password manager is among them. */
  async windows(): Promise<SeenWindow[]> {
    const windows = await this.deps.eyes.windows();
    if (windows.some((window) => !window.isOurs && (window.isPrivate === true || isPasswordManager(window)))) notSeen(PRIVATE);
    return windows;
  }

  /** Waits for the question that is open to end, or for this call to. */
  private async turn(looker: Looker, signal: AbortSignal): Promise<void> {
    if (signal.aborted) refuse(CANCELLED);
    const ended = new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true });
    });
    await Promise.race([this.unlocking, ended]);
    await this.check(looker, signal);
  }

  private async ask(looker: Looker, wanted: Wanted, asking: Asking): Promise<void> {
    await looker.allow(wanted, asking);
    await this.check(looker, asking.signal);
    await this.unlock(looker, wanted, asking);
    await this.check(looker, asking.signal);
  }

  private async unlock(looker: Looker, wanted: Wanted, { signal, code }: Asking): Promise<void> {
    try {
      await this.deps.eyes.open(wanted, code, looker.acts === true);
      this.cancelled = 0;
    } catch (err) {
      looker.takeBack(wanted);
      // A stop cancels that question too, and is no answer of the user's.
      if (err instanceof NotUnlocked && !signal.aborted) this.cancelled += 1;
      throw err;
    }
  }
}
