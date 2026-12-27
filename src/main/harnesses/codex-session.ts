// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A codex rollout as a row of the sessions list (codex.ts).

import { statSync, type Stats } from 'node:fs';
import { scanLines } from '../jsonl-scan';
import { messageWindowsOf, messageWindowColumns } from '../message-windows';
import { isSubagentMeta, messageText, sessionIdFromPath, userText } from './codex-rollout';
import type { RolloutEntry, RolloutPayload } from './codex-rollout';

/** What one reading of a rollout gathers. */
interface Gathered {
  projectPath: string | null;
  summary: string;
  messageCount: number;
  textParts: string[];
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  subagent: boolean;
}

const nothing = (): Gathered => ({ projectPath: null, summary: '', messageCount: 0, textParts: [], firstTimestamp: null, lastTimestamp: null, subagent: false });

/** The first record of a rollout; false stops the reading. */
function takeMeta(got: Gathered, payload: RolloutPayload): false | undefined {
  // Sub-agent threads are recorded as ordinary rollouts, but codex refuses
  // to resume one directly ("cannot resume an unloaded multi-agent v2
  // sub-agent through its parent"). Showing them would mean offering a
  // resume that always fails. Claude's subagent transcripts are already
  // excluded — they live in a subagents/ subdirectory the indexer never
  // scans — so this keeps the two consistent.
  if (isSubagentMeta(payload)) {
    got.subagent = true;
    return false;
  }
  got.projectPath = got.projectPath || payload.cwd || null;
  return undefined;
}

function addText(got: Gathered, { role, text, ts }: { role: string; text: string; ts: string | undefined }): void {
  // Settings, usage records and injected context can be appended when an
  // old thread is opened. Only conversation messages advance its date.
  if (ts && (!got.lastTimestamp || ts > got.lastTimestamp)) got.lastTimestamp = ts;
  got.messageCount++;
  if (!got.summary && role === 'user' && text) got.summary = text.slice(0, 120);
  // Keep full conversation text; tool calls/results and reasoning never
  // reach this branch because they are not user/assistant messages.
  if (text) got.textParts.push(text);
}

function takeMessage(got: Gathered, payload: RolloutPayload, ts: string | undefined): void {
  const role = payload.role;
  if (role !== 'user' && role !== 'assistant') return; // 'developer' is CLI scaffolding
  const text = role === 'user' ? userText(payload, messageText) : messageText(payload.content);
  if (text !== null) addText(got, { role, text, ts });
}

function takeLine(got: Gathered, line: string): false | undefined {
  let entry: RolloutEntry;
  try {
    entry = JSON.parse(line) as RolloutEntry;
  } catch {
    return undefined;
  }

  const ts = entry.timestamp;
  // ISO-8601 UTC strings — lexicographic comparison is chronological
  if (ts && (!got.firstTimestamp || ts < got.firstTimestamp)) got.firstTimestamp = ts;

  const payload = entry.payload;
  if (!payload) return undefined;
  if (entry.type === 'session_meta') return takeMeta(got, payload);
  if (entry.type === 'response_item' && payload.type === 'message') takeMessage(got, payload, ts);
  return undefined;
}

interface Rollout {
  sessionId: string;
  folder: string;
  filePath: string;
  projectPath: string;
  stat: Stats;
}

function rowOf(got: Gathered, { sessionId, folder, filePath, projectPath, stat }: Rollout) {
  const { summary, messageCount, textParts, firstTimestamp, lastTimestamp } = got;
  return {
    sessionId,
    folder,
    projectPath,
    runtime: 'codex',
    sessionFile: filePath,
    summary,
    firstPrompt: summary,
    created: firstTimestamp || stat.birthtime.toISOString(),
    modified: lastTimestamp || firstTimestamp || stat.birthtime.toISOString(),
    fileMtime: stat.mtime.toISOString(),
    messageCount,
    textContent: textParts.join('\n'),
    ...messageWindowColumns(messageWindowsOf(textParts)),
    slug: null,
    customTitle: null,
    aiTitle: null,
  };
}

/**
 * Parse one rollout into the same session shape Claude's parser returns.
 *
 * Only `response_item` message records are counted. Older codex versions ALSO
 * emit event_msg user_message/agent_message records carrying the same text, so
 * counting both would double every message; response_item is the one present in
 * every rollout on disk, event_msg is not.
 */
export function readSessionFile(filePath: string, folder: string) {
  try {
    const stat = statSync(filePath);

    const sessionId = sessionIdFromPath(filePath);
    if (!sessionId) return null;

    const got = nothing();
    const onLine = (line: string) => takeLine(got, line);
    // Tool output can make rollouts hundreds of MB. Keep one line at a time
    // instead of retaining the entire file and a second array of split lines.
    const scan = scanLines(filePath, 0, onLine, stat.size);
    if (scan.tail && !scan.stopped) onLine(scan.tail);
    // No cwd means no project to file it under; no user turn means the session
    // was opened and abandoned. Either way there is nothing to show.
    const { projectPath, subagent, summary, messageCount } = got;
    if (subagent || !projectPath || !summary || messageCount < 1) return null;

    return rowOf(got, { sessionId, folder, filePath, projectPath, stat });
  } catch {
    return null;
  }
}
