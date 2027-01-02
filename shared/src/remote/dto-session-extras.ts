// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's own menu offers a paired phone beyond the basics (src/main/remote-session-extras.ts).

import type { SessionPullRequest } from '../session-next-step';

/** By session id: none with the switch in Settings › Features off. */
interface SessionPullRequestsAnswer {
  bySession?: Partial<Record<string, SessionPullRequest[]>>;
  error?: string;
}

/** A question a session still waits on; `more` counts the others of the same call. */
interface OpenQuestionDto {
  sessionId: string;
  callId: string;
  session: string;
  project: string | null;
  text: string;
  more: number;
  at: number;
}

/** A change a session made with its tools: what, and the values before and after, a line each. */
interface SessionChangeDto {
  id: number;
  at: number;
  what: string;
  before: string[];
  after: string[];
  canUndo: boolean;
  undoneAt: number | null;
}

/** What "Continue in…" shows before it starts: the old session, the part of the first prompt that stays, and the instructions to begin with. */
interface ContinuationPlanDto {
  title: string;
  cli: string;
  projectPath: string;
  running: boolean;
  head: string;
  instructions: string;
  /** The project of the old session. */
  projectId?: string | null;
  /** The agent of the old session, when it can go on: the new one is its by default. */
  agentProfileId?: string;
}

/** What each session that continues another one goes on from: the ids, the oldest link first, and its title. */
type SessionLinksDto = Partial<Record<string, { from: string[]; title: string }>>;

/** What a session with no conversation yet was started with: its CLI, its folder and the options that CLI reads. */
interface SessionLaunchDto {
  runtime: string;
  projectPath: string;
  options: Record<string, unknown>;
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

export type { ContinuationPlanDto, OpenQuestionDto, SessionChangeDto, SessionLaunchDto, SessionLinksDto, SetAsideDto, SessionsLaterAnswer, SessionPullRequestsAnswer };
