// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why the screen was not looked at, or nothing was drawn, said twice: for a
// session, which reads it as the answer of its tool, and for the user, who
// reads it when it was Axiboard that looked for them.

import { Refusal } from '../session-control-messages';

export class NotSeen extends Refusal {
  readonly forUser: string;

  constructor(forSession: string, forUser: string) {
    super(forSession);
    this.forUser = forUser;
  }
}

/** For who reads it far from the computer: what no phone can do. */
export const UNLOCK_BY_HAND = 'The system shows nothing of a locked screen, and no phone can unlock it: the computer has to be unlocked by hand.';

/** The two texts of one reason, the session's first. */
export type WhyNotSeen = readonly [forSession: string, forUser: string];

export function notSeen([forSession, forUser]: WhyNotSeen): never {
  throw new NotSeen(forSession, forUser);
}
