// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A snapshot of every live PTY, for a client that connects after the
// busy / attention transitions it would otherwise have heard about.

import type { OtherCli } from '../../shared/src/other-cli';
import type { ContextUsage, SessionAwaiting, SessionBackground, SessionQuiet } from '../../shared/src/remote/dto';

/** What the snapshot reads of a live session. */
export interface LiveSession {
  realSessionId?: string | null;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  runtime?: string | null;
  projectPath?: string | null;
  projectId?: string | null;
  trackId?: string | null;
  _cliBusy?: boolean;
  exited?: boolean;
  _subagentsBusy?: boolean;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  /** A question of Axiboard's waits for the user (app/confirmation-wiring.ts). */
  _confirming?: boolean;
  pendingLaunch?: unknown;
  _openedAt?: number | null;
  _context?: ContextUsage;
  _quiet?: SessionQuiet;
  _awaiting?: SessionAwaiting;
  _inCircle?: boolean;
  _background?: SessionBackground;
}

/** The snapshot of one live session. */
export interface SessionState {
  sessionId: string;
  type: 'terminal' | 'cli';
  /** The CLI the user added that the terminal runs; left out for any other. */
  otherCli?: OtherCli;
  runtime: string | null;
  projectPath: string | null;
  projectId: string | null;
  trackId: string | null;
  busy: boolean;
  subagents: boolean;
  attention: boolean;
  /** The attention is for a question of Axiboard's; left out when there is none. */
  confirming?: boolean;
  exited: boolean;
  starting: boolean;
  startedAt: number | null;
  /** The tokens in its context (context-usage.ts); left out while unknown or switched off. */
  context?: ContextUsage;
  /** It works, and has been quiet for a while (session-quiet.ts). */
  quiet?: SessionQuiet;
  /** Its turn is over, or will be, and it waits for something else than the user (session-awaiting.ts). */
  awaiting?: SessionAwaiting;
  /** What it waits for waits for it in turn: the tools and the waits take it for idle. */
  inCircle?: boolean;
  /** What its CLI runs in the background (background-tasks.ts). */
  background?: SessionBackground;
}

/** Which session it is, and where. */
function placeOf(key: string, session: LiveSession): Pick<SessionState, 'sessionId' | 'type' | 'otherCli' | 'runtime' | 'projectPath' | 'projectId' | 'trackId'> {
  return {
    sessionId: session.realSessionId || key,
    type: session.isPlainTerminal ? 'terminal' : 'cli',
    ...(session.otherCli && { otherCli: session.otherCli }),
    runtime: session.isPlainTerminal ? null : session.runtime || null,
    projectPath: session.projectPath || null,
    projectId: session.projectId || null,
    trackId: session.trackId || null,
  };
}

/** What it is doing. */
function activityOf(session: LiveSession): Pick<SessionState, 'busy' | 'subagents' | 'attention' | 'confirming' | 'exited' | 'starting'> {
  return {
    busy: !!session._cliBusy,
    // A subagent is working while the main agent waits (main.js sweepSubagents).
    subagents: !session.exited && !!session._subagentsBusy,
    // Waiting for the user: a permission or a question, from the title (codex)
    // or a notification (Claude). Cleared when the CLI starts working again.
    // Or a question of Axiboard's, until it is closed.
    attention: !!(session._titleAttention || session._needsAttention || session._confirming),
    ...(session._confirming && { confirming: true }),
    exited: !!session.exited,
    // Launched, but the CLI has not written the transcript that gives it its real id yet.
    starting: !!(session.pendingLaunch && !session.realSessionId),
  };
}

/** When it started, and what is known of it besides. */
function knownOf(session: LiveSession): Pick<SessionState, 'startedAt' | 'context' | 'quiet' | 'awaiting' | 'inCircle' | 'background'> {
  return {
    startedAt: session._openedAt || null,
    ...(session._context && { context: session._context }),
    ...(session._quiet && { quiet: session._quiet }),
    ...(session._awaiting && { awaiting: session._awaiting }),
    ...(session._inCircle && { inCircle: true }),
    ...(session._background && { background: session._background }),
  };
}

/** One entry per live session, under the id the rest of the app uses for it. */
export function sessionStates(activeSessions: Iterable<[string, LiveSession], unknown, unknown>): SessionState[] {
  const seen = new Set<LiveSession>();
  const states: SessionState[] = [];
  for (const [key, session] of activeSessions) {
    if (seen.has(session)) continue;
    seen.add(session);
    states.push({ ...placeOf(key, session), ...activityOf(session), ...knownOf(session) });
  }
  return states;
}
