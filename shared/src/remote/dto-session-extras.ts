// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's own menu offers a paired phone beyond the basics (src/main/remote-session-extras.ts).

import type { SessionPullRequest } from '../session-next-step';

/** By session id: none with the switch in Settings › Features off. */
interface SessionPullRequestsAnswer {
  bySession?: Partial<Record<string, SessionPullRequest[]>>;
  error?: string;
}

/** Until when a session is set aside (ISO 8601), and why. */
interface SetAsideDto {
  until: string;
  note: string;
}

/** `isOn`: the switch in Settings › Features; off, nothing is set aside. */
interface SessionsLaterAnswer {
  isOn: boolean;
  bySession: Partial<Record<string, SetAsideDto>>;
}

export type { SetAsideDto, SessionsLaterAnswer, SessionPullRequestsAnswer };
