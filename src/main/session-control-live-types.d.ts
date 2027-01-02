// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the live sessions as session-control-live.ts follows them.

import type { SessionAwaiting, SessionBackground } from '../../shared/src/remote/dto';

/** The session-states.js entry of a live session. */
export interface LiveSessionState {
  busy?: boolean;
  subagents?: boolean;
  starting?: boolean;
  attention?: boolean;
  /** A question of Axiboard's waits for the user: OpenCode's service only sees a tool at work. */
  confirming?: boolean;
  exited?: boolean;
  /** What it waits for, and whether that waits for it in turn (session-awaiting.ts). */
  awaiting?: SessionAwaiting;
  inCircle?: boolean;
  background?: SessionBackground;
}

/** What OpenCode's service says a session does. */
export type AgentAnswer = string | null | undefined;

export type SessionStateName = 'starting' | 'working' | 'waiting' | 'awaiting' | 'idle' | 'exited' | 'closed';

export interface Look {
  state: SessionStateName;
  hasWorked: boolean;
  /** What it waits for, and whether that waits for it in turn. */
  awaiting?: SessionAwaiting;
  inCircle?: boolean;
}

export type Timer = ReturnType<typeof setTimeout>;

/** A session followed while a call runs: its id is always the current one. */
export interface FollowedSession {
  id: string;
  release: () => void;
}

/** What a session waits for, as the tools say it: in words that name no other session, and until when at most. */
export interface AwaitingNote {
  sessionId: string;
  for: string;
  until: string;
}

export interface WaitOptions {
  /** The session that waits: none for the app's own waits. */
  caller?: FollowedSession | undefined;
  until?: string | undefined;
  seconds: number;
  signal?: AbortSignal | undefined;
}

export interface WaitResult {
  done: { sessionId: string; state: SessionStateName; note?: string }[];
  pending: string[];
  timedOut: boolean;
  /** Those of the pending ones that go on by themselves later, and what they wait for; left out when there are none. */
  awaiting?: AwaitingNote[];
}

export interface LiveSessionsOptions {
  liveState: (id: string) => LiveSessionState | null | undefined;
  agentState?: ((id: string) => Promise<AgentAnswer> | null | undefined) | undefined;
  setTimer?: ((callback: () => void, ms: number) => Timer) | undefined;
  clearTimer?: ((timer: Timer | undefined) => void) | undefined;
}
