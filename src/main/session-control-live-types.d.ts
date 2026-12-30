// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the live sessions as session-control-live.ts follows them.

/** The session-states.js entry of a live session. */
export interface LiveSessionState {
  busy?: boolean;
  subagents?: boolean;
  starting?: boolean;
  attention?: boolean;
  /** A question of Axiboard's waits for the user: OpenCode's service only sees a tool at work. */
  confirming?: boolean;
  exited?: boolean;
}

/** What OpenCode's service says a session does. */
export type AgentAnswer = string | null | undefined;

export type SessionStateName = 'starting' | 'working' | 'waiting' | 'idle' | 'exited' | 'closed';

export interface Look {
  state: SessionStateName;
  hasWorked: boolean;
}

export type Timer = ReturnType<typeof setTimeout>;

/** A session followed while a call runs: its id is always the current one. */
export interface FollowedSession {
  id: string;
  release: () => void;
}

export interface WaitOptions {
  until?: string | undefined;
  seconds: number;
  signal?: AbortSignal | undefined;
}

export interface WaitResult {
  done: { sessionId: string; state: SessionStateName }[];
  pending: string[];
  timedOut: boolean;
}

export interface LiveSessionsOptions {
  liveState: (id: string) => LiveSessionState | null | undefined;
  agentState?: ((id: string) => Promise<AgentAnswer> | null | undefined) | undefined;
  setTimer?: ((callback: () => void, ms: number) => Timer) | undefined;
  clearTimer?: ((timer: Timer | undefined) => void) | undefined;
}
