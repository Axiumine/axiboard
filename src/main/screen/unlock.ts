// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question of the system before the screen of a Mac may be seen: Touch ID,
// or the password. Another program could have the same question shown at the
// moment the user expects Axiboard's, so each has a code that Axiboard shows
// first, in its own question. The code is for the user's eyes alone: it goes
// into no log, to no session and to no phone.

import { randomInt } from 'node:crypto';
import { NotSeen } from './not-seen';

/** Three digits, new each time. */
export const newCode = (): string => String(randomInt(1000)).padStart(3, '0');

/** What the user has to know before that question comes, in the one that Axiboard asks first. */
export const macAsks = (code: string): string => `For Touch ID or your password, with the code ${code}. If it shows another code, or none, cancel it: it is not Axiboard that asks.`;

/** The user cancelled that question, or did not answer it. */
export class NotUnlocked extends NotSeen {
  constructor() {
    super('The user did not unlock it with Touch ID or the password of the Mac, so nothing was looked at.', 'You did not unlock it with Touch ID or the password of the Mac, so nothing was looked at.');
  }
}
