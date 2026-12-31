// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Notes proposed from what is counted: the signals of the activity index over the sessions of an agent, project by
// project ("npm test retried 4 times in 3 sessions"). The user asks for the note; it waits for their yes like any
// proposal. No model is asked.

import type Database from 'better-sqlite3';
import { signalText } from '../../../shared/src/activity-text';
import type { ActivitySignal, SignalKind } from '../../../shared/src/activity-types';
import { AGENT_MEMORY_TEXT_MAX, AGENT_PROPOSALS_MAX } from '../../../shared/src/agent-knowledge';
import { createSignals } from '../activity/signals';
import { Refusal } from '../session-control-messages';
import type { AgentMemoryBook } from './agent-memory';
import { oneLine } from './knowledge-text';

const KINDS: readonly SignalKind[] = ['retried', 'repeated-command', 'failing-tool'];
const DAYS = 30;
const SUBJECT_MAX = 160;

export interface LearningDeps {
  db: Database.Database;
  memories: Pick<AgentMemoryBook, 'list' | 'learnt'>;
  /** The proposals of the agent that wait for the user. */
  waiting(profileId: string): number;
  nowMs(): number;
}

export interface Learning {
  kind: SignalKind;
  subject: string;
  /** "failed and was tried again 4 times in 3 sessions". */
  detail: string;
  projectId: string;
  /** The agent has a note of it already, in use or waiting. */
  noted: boolean;
}

const quoted = (subject: string): string => `\`${oneLine(subject).slice(0, SUBJECT_MAX)}\``;

/** The sessions of an agent by their project, but for the projects whose review of the activity is off. */
function sessionsByProject(db: Database.Database, profileId: string): Map<string, string[]> {
  const rows = db
    .prepare<[string], { projectId: string; sessionId: string }>(
      `SELECT projectId, sessionId FROM agent_profile_sessions WHERE profileId = ? AND projectId IS NOT NULL
       AND projectId NOT IN (SELECT projectId FROM activity_off WHERE use IN ('index', 'review'))`,
    )
    .all(profileId);
  const found = new Map<string, string[]>();
  for (const { projectId, sessionId } of rows) found.set(projectId, [...(found.get(projectId) ?? []), sessionId]);
  return found;
}

export function learningsOf(deps: LearningDeps, profileId: string): Learning[] {
  let projects: Map<string, string[]>;
  try {
    projects = sessionsByProject(deps.db, profileId);
  } catch (err) {
    // The activity index has made no table yet.
    if (err instanceof Error && err.message.includes('no such table')) return [];
    throw err;
  }
  if (projects.size === 0) return [];
  const find = createSignals(deps.db);
  const since = new Date(deps.nowMs() - DAYS * 24 * 60 * 60 * 1000).toISOString();
  const entries = deps.memories.list(profileId);
  return [...projects].flatMap(([projectId, sessionIds]) =>
    find({ sessionIds, since }, KINDS).map((signal: ActivitySignal) => {
      const { detail } = signalText(signal);
      const noted = entries.some((entry) => entry.projectId === projectId && entry.text.includes(quoted(signal.subject)));
      return { kind: signal.kind, subject: signal.subject, detail, projectId, noted };
    }),
  );
}

function noteOf({ kind, subject, detail }: Learning): string {
  const what = quoted(subject);
  if (kind === 'repeated-command') return `${what} is run often here (${detail.replace(/:.*/, '')}): know it before looking for it.`;
  if (kind === 'retried') return `${what} often fails here and is tried again: find out why before running it a second time.`;
  return `The tool ${what} often fails here: check what it needs before calling it.`;
}

/** The note of one learning, as a proposal; it is read again here, never taken from the window. */
export function proposeNote(deps: LearningDeps, profileId: string, asked: { projectId: unknown; kind: unknown; subject: unknown }): void {
  const found = learningsOf(deps, profileId).find((one) => one.projectId === asked.projectId && one.kind === asked.kind && one.subject === asked.subject);
  if (!found) throw new Refusal('This is not counted any more.');
  if (deps.waiting(profileId) >= AGENT_PROPOSALS_MAX) throw new Refusal(`${AGENT_PROPOSALS_MAX} proposals of this agent wait for you already. Answer some of them first.`);
  const text = noteOf(found).slice(0, AGENT_MEMORY_TEXT_MAX);
  // Proposed by no session: it is what is counted in all of them.
  if (!deps.memories.learnt({ profileId, projectId: found.projectId, sessionId: null, evidence: [] }, { text, kind: 'lesson' })) throw new Refusal('The agent has this note already, in use or waiting.');
}
