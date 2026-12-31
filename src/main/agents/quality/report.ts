// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// done_when: the condition goes in the prompt, and the report of the session keeps apart what Axiboard saw (commands
// with their outcome, files, pull requests) from what the session says of itself.

import type Database from 'better-sqlite3';

export function withDoneWhen(prompt: string, doneWhen: string | undefined): string {
  if (!doneWhen?.trim()) return prompt;
  return `${prompt}\n\nDone when: ${doneWhen.trim()}\nWork until this holds, or say why it cannot. End your last answer with how you checked it.`;
}

const COMMANDS = 15;
const FILES = 30;

/** What the activity index saw of a session: it may run behind, and is empty when activity is off. */
export function seenOf(db: Database.Database, sessionId: string): { commands: { command: string; outcome: string }[]; files: string[]; pullRequests: { url: string; state: string }[] } {
  const commands = db
    .prepare<[string, number], { command: string; state: string }>("SELECT target AS command, state FROM activity_actions WHERE sessionId = ? AND tool IN ('Bash', 'PowerShell') ORDER BY at DESC, id DESC LIMIT ?")
    .all(sessionId, COMMANDS)
    .reverse()
    .map(({ command, state }) => ({ command, outcome: state === 'open' ? 'not finished' : state }));
  const files = db
    .prepare<[string, number], { target: string }>("SELECT target FROM activity_actions WHERE sessionId = ? AND tool IN ('Edit', 'Write', 'NotebookEdit') AND target <> '' GROUP BY target ORDER BY MAX(at) DESC LIMIT ?")
    .all(sessionId, FILES)
    .map((row) => row.target);
  const pullRequests = db.prepare<[string], { url: string; state: string }>("SELECT p.url AS url, COALESCE(s.state, 'unknown') AS state FROM session_pull_requests p LEFT JOIN session_pull_request_states s USING (url) WHERE p.sessionId = ? AND p.isRemoved = 0 ORDER BY p.linkedAt").all(sessionId);
  return { commands, files, pullRequests };
}
