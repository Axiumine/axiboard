// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session at work last left behind: when its transcript, or one of its
// subagents', was last written, and the command that has not ended. The
// transcripts tell the first; the activity index the second, so a project
// whose Activity is off has no command.

import type Database from 'better-sqlite3';
import type { Harness } from './harnesses/types';
import { sourcesOf, type ListedSession } from './activity/sources';
import { fieldOf } from '../common/unknown-values';
import fs from 'node:fs';

export interface OpenCommand {
  /** Its first words, as the activity index keeps them: secrets masked. */
  command: string;
  since: number;
  /** A subagent runs it. */
  ofSubagent: boolean;
}

export interface WorkSigns {
  /** The last thing written since the turn began; the turn's own start when there is none. */
  lastAt: number;
  command: OpenCommand | null;
}

interface CommandRow {
  command: string;
  at: string;
  agent: string | null;
  path: string;
}

/** An agent that goes on this long after a call has had its answer: the call only looks open (it was cancelled). */
const GOES_ON = '+60 seconds';
const COMMAND_CHARS = 60;

const shortened = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > COMMAND_CHARS ? `${line.slice(0, COMMAND_CHARS - 1)}…` : line;
};

/** Whether Claude Code marked the subagent of a transcript as ended: what it left open is not running. */
function isFinished(transcript: string): boolean {
  try {
    return fieldOf(JSON.parse(fs.readFileSync(transcript.replace(/\.jsonl$/, '.meta.json'), 'utf8')), 'finished') === true;
  } catch {
    return false;
  }
}

/** Reads the signs of a session since its turn began. `database` has the activity's tables by the time it is asked. */
export function createWorkSigns(database: Database.Database, getHarness: (id: string | null | undefined) => Harness) {
  let stmts: ReturnType<typeof prepare> | undefined;
  const prepare = () => ({
    last: database.prepare<[string, string], { at: string | null }>('SELECT MAX(at) AS at FROM activity_actions WHERE sessionId = ? AND at >= ?'),
    commands: database.prepare<[string, string], CommandRow>(`
      SELECT COALESCE(NULLIF(a.gist, ''), a.target) AS command, a.at, a.agent, f.path FROM activity_actions a JOIN activity_files f ON f.id = a.fileId
      WHERE a.sessionId = ? AND a.at >= ? AND a.state = 'open' AND a.tool IN ('Bash', 'PowerShell', 'bash')
        AND NOT EXISTS (SELECT 1 FROM activity_actions n WHERE n.sessionId = a.sessionId AND n.agent IS a.agent AND n.at > strftime('%Y-%m-%dT%H:%M:%fZ', a.at, '${GOES_ON}'))
      ORDER BY a.at`),
  });

  return function signsOf(row: ListedSession, since: number): WorkSigns {
    const { last, commands } = (stmts ??= prepare());
    const from = new Date(since).toISOString();
    const written = sourcesOf(row, getHarness(row.runtime)).map((source) => source.changedAt);
    const open = commands.all(row.sessionId, from).find(({ agent, path }) => agent === null || !isFinished(path));
    return {
      lastAt: Math.max(since, Date.parse(last.get(row.sessionId, from)?.at ?? '') || 0, ...written),
      command: open ? { command: shortened(open.command), since: Date.parse(open.at), ofSubagent: open.agent !== null } : null,
    };
  };
}
