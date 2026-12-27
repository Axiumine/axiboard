// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcripts whose actions are to be read: those of the sessions Axiboard
// lists, and those of their subagents, which the lists leave out. Claude Code
// keeps a subagent's in a folder named after its session; Codex among the
// others, naming its parent; OpenCode in its database.
import fs from 'node:fs';
import path from 'node:path';
import type { Harness, SessionRow } from '../harnesses/types';
import { scanLines } from '../jsonl-scan';
import { parseLine, recordOf, textOf } from './events';
import type { OpencodeMessage } from './extract-opencode';
import type { SessionFacts } from './store';
import { isObject } from '../../common/unknown-values';
import { narrowed } from '../../common/narrow';

/** The part of the OpenCode harness that is not every harness's. */
export interface OpencodeSource {
  childSessionIds(sessionId: string): string[];
  readMessagesSince(sessionId: string, cursor: number): { messages: OpencodeMessage[]; cursor: number; reset: boolean };
}

/** Is it the harness that keeps its sessions in a database, as OpenCode's does. */
export function isOpencodeSource(harness: unknown): harness is Harness & OpencodeSource {
  return isObject(harness) && typeof harness.childSessionIds === 'function';
}

/** One transcript to read. */
export interface Source {
  /** Its path, or `opencode:<session>` for a session of OpenCode's database. */
  path: string;
  /** Changes when there is more to read. */
  stamp: string;
  /** When it last changed (ms since the epoch). */
  changedAt: number;
  agent: string | null;
  facts: SessionFacts;
}

export type ListedSession = Pick<SessionRow, 'sessionId' | 'folder' | 'projectPath' | 'runtime' | 'sessionFile' | 'aiTitle' | 'summary'>;

export const OPENCODE = 'opencode:';
/** How the transcripts are read. A change to what is taken from them raises it, and every one there is gets read again. */
export const READ_AS = 'v5';

/** What a file is now, or null when it is not there. */
export function stampOf(file: string): Pick<Source, 'stamp' | 'changedAt'> | null {
  try {
    const { size, mtimeMs } = fs.statSync(file);
    return { stamp: `${READ_AS}:${size}:${mtimeMs}`, changedAt: mtimeMs };
  } catch {
    return null;
  }
}

function transcriptsIn(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.jsonl'))
      .map((file) => path.join(dir, file));
  } catch {
    return [];
  }
}

export const factsOf = (row: ListedSession): SessionFacts => ({
  sessionId: row.sessionId,
  cli: row.runtime || 'claude',
  projectPath: row.projectPath,
  title: row.aiTitle || row.summary || null,
});

function fileSource(file: string, agent: string | null, facts: SessionFacts): Source[] {
  const stamp = stampOf(file);
  return stamp === null ? [] : [{ path: file, ...stamp, agent, facts }];
}

function claudeSources(row: ListedSession, file: string): Source[] {
  const facts = factsOf(row);
  const agents = transcriptsIn(path.join(path.dirname(file), row.sessionId, 'subagents'));
  return [...fileSource(file, null, facts), ...agents.flatMap((agent) => fileSource(agent, path.basename(agent, '.jsonl').replace(/^agent-/, ''), facts))];
}

function opencodeSources(row: ListedSession, harness: Harness & OpencodeSource): Source[] {
  const facts = factsOf(row);
  const source = (sessionId: string, agent: string | null): Source => {
    const changed = String(harness.sessionStamp?.({ sessionId }) ?? '');
    return { path: `${OPENCODE}${sessionId}`, stamp: `${READ_AS}:${changed}`, changedAt: Date.parse(changed) || 0, agent, facts };
  };
  return [source(row.sessionId, null), ...harness.childSessionIds(row.sessionId).map((id) => source(id, id))];
}

/** The transcripts of a listed session. */
export function sourcesOf(row: ListedSession, harness: Harness): Source[] {
  if (harness.id === 'opencode') return opencodeSources(row, narrowed(harness, isOpencodeSource, 'OpenCode'));
  const file = harness.transcriptPath(row);
  if (!file) return [];
  return harness.id === 'claude' ? claudeSources(row, file) : fileSource(file, null, factsOf(row));
}

/** The ids of the answers in a Claude transcript; none when it is not there. */
export function claudeAnswers(file: string): ReadonlySet<string> {
  const ids = new Set<string>();
  const read = (line: string): void => {
    if (!line.includes('"assistant"')) return;
    const id = textOf(recordOf(parseLine(line)?.message).id);
    if (id) ids.add(id);
  };
  try {
    read(scanLines(file, 0, read).tail);
  } catch {
    /* deleted since: what was copied from it cannot be told */
  }
  return ids;
}

/** The thread that started a Codex subagent, from the first line of its rollout; null for a thread of the user's. */
export function codexParent(file: string): string | null {
  let parent: string | null = null;
  try {
    scanLines(file, 0, (line) => {
      parent = textOf(recordOf(parseLine(line)?.payload).parent_thread_id) || null;
      return false;
    });
  } catch {
    return null;
  }
  return parent;
}
