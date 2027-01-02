// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session can wait for, and whether it has happened: a time, the end of another session, the checks of a branch
// or a pull request, a file that changes. `continue` is the user's: the session goes on when its usage limit resets.

import type { UnattendedState } from './unattended-sessions';

export type WaitSpec = { kind: 'time'; at: number } | { kind: 'continue'; at: number } | { kind: 'session'; sessionId: string } | { kind: 'ci'; folder: string; branch?: string; pullRequest?: number } | { kind: 'file'; path: string; stamp: string };

export type CheckState = 'pending' | 'success' | 'failure' | 'none' | 'unknown';

export interface WaitProbes {
  sessionState: (sessionId: string) => UnattendedState;
  checks: (folder: string, ref: { branch?: string; pullRequest?: number }) => Promise<CheckState>;
  /** The size and time of a file, '' when there is none. */
  stampOf: (path: string) => string;
}

/** A session may look idle before its first turn, and checks may not be registered yet. */
const IDLE_AFTER_MS = 60_000;
const NO_CHECKS_AFTER_MS = 5 * 60_000;

const clockOf = (at: number): string => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** What the checks are of, in words. */
export const checkName = ({ branch, pullRequest }: { branch?: string; pullRequest?: number }): string => (pullRequest === undefined ? `branch ${branch ?? ''}` : `pull request #${pullRequest}`);

/** What a session waits for, in words. */
export function describeWait(spec: WaitSpec): string {
  if (spec.kind === 'time') return `until ${clockOf(spec.at)}`;
  if (spec.kind === 'continue') return `continues at ${clockOf(spec.at)}, when the usage limit resets`;
  if (spec.kind === 'session') return `for session ${spec.sessionId} to finish`;
  if (spec.kind === 'ci') return `for the checks of ${checkName(spec)}`;
  return `for ${spec.path} to change`;
}

async function checksNews(spec: Extract<WaitSpec, { kind: 'ci' }>, probes: WaitProbes, age: number): Promise<string | null> {
  const state = await probes.checks(spec.folder, spec);
  if (state === 'success') return `The checks of ${checkName(spec)} passed.`;
  if (state === 'failure') return `The checks of ${checkName(spec)} failed.`;
  return state === 'none' && age >= NO_CHECKS_AFTER_MS ? `There are no checks on ${checkName(spec)}.` : null;
}

function sessionNews(sessionId: string, probes: WaitProbes, age: number): string | null {
  const state = probes.sessionState(sessionId);
  if (state === 'ended') return `Session ${sessionId} has ended.`;
  if (state === 'waiting') return `Session ${sessionId} waits for the user.`;
  return state === 'idle' && age >= IDLE_AFTER_MS ? `Session ${sessionId} has finished its turn.` : null;
}

/** What to tell the session that waits, or null while it is not time. */
export async function waitNews(spec: WaitSpec, probes: WaitProbes, { createdAt, now }: { createdAt: number; now: number }): Promise<string | null> {
  if (spec.kind === 'time' || spec.kind === 'continue') return now >= spec.at ? `It is ${clockOf(now)}.` : null;
  if (spec.kind === 'session') return sessionNews(spec.sessionId, probes, now - createdAt);
  if (spec.kind === 'ci') return checksNews(spec, probes, now - createdAt);
  return probes.stampOf(spec.path) === spec.stamp ? null : `${spec.path} has changed.`;
}
