// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's message rows, and the records the viewer renders of them (opencode.ts).

import { isList } from '../../common/unknown-values';
import { toolCall } from './opencode-tool-names';

/** One part of a message's content (also what a session_part row holds). */
export interface Part {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  state?: {
    input?: unknown;
    status?: string;
    error?: { message?: string };
    content?: unknown;
  };
}

/** A message's `data` column, parsed. */
export interface MessageData {
  text?: unknown;
  content?: unknown;
  time?: { created?: number; completed?: number };
  shellID?: string;
  command?: string;
  status?: string;
  output?: unknown;
  exit?: unknown;
  error?: { message?: unknown };
}

/** A message row as toViewerEntries takes it (data raw or already parsed). */
interface ViewerRow {
  id?: string;
  type: string;
  seq: number;
  time_created: number;
  data: unknown;
}

interface ViewerEntry {
  type: string;
  timestamp: string | null;
  message: { role: string; content: unknown[] };
  isApiErrorMessage?: boolean;
}

export function iso(ms: unknown): string | null {
  return Number.isFinite(Number(ms)) ? new Date(Number(ms)).toISOString() : null;
}

/** What OpenCode keeps in a `data` column, parsed; raw data that is no text is taken as it is. */
export function parseData(data: unknown): unknown {
  if (typeof data !== 'string') return data || {};
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return {};
  }
}

/** A message's `data`, as OpenCode keeps it in that column. */
export function messageData(data: unknown): MessageData;
export function messageData(data: unknown): unknown {
  return parseData(data);
}

/** The same for a part kept in a row of its own. */
export function partData(data: unknown): Part;
export function partData(data: unknown): unknown {
  return parseData(data);
}

export function partsOf(data: MessageData | null | undefined): Array<Part | null | undefined> {
  const content = data?.content;
  return isList(content) ? content.filter((part): part is Part | null | undefined => part === undefined || typeof part === 'object') : [];
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Array<Part | null | undefined>).map((c) => (c && c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('');
}

function entry(type: string, timestamp: string | null, content: unknown, extra?: { isApiErrorMessage?: boolean }): ViewerEntry {
  return { type, timestamp, message: { role: type, content: [content] }, ...extra };
}

const asText = (value: unknown): string => String(value);

function userEntries(data: MessageData, timestamp: string | null): ViewerEntry[] {
  const text = typeof data.text === 'string' ? data.text : '';
  return text ? [entry('user', timestamp, { type: 'text', text })] : [];
}

/** A `!` command: the call, and its outcome once it has one. */
function shellEntries(seq: number, data: MessageData, timestamp: string | null): ViewerEntry[] {
  const callId = data.shellID || `shell-${seq}`;
  const out = [entry('assistant', timestamp, { type: 'tool_use', id: callId, name: 'Bash', input: { command: data.command || '' } })];
  if (data.status && data.status !== 'running') {
    out.push(
      entry('user', timestamp, {
        type: 'tool_result',
        tool_use_id: callId,
        content: typeof data.output === 'string' ? data.output : '',
        is_error: data.status === 'error' || (Number.isFinite(data.exit) && data.exit !== 0),
      }),
    );
  }
  return out;
}

/** A tool call of an answer, and its outcome once it has one. */
function toolEntries(part: Part, timestamp: string | null): ViewerEntry[] {
  const callId = part.id || null;
  const { name, input } = toolCall(part);
  return [entry('assistant', timestamp, { type: 'tool_use', id: callId, name, input }), ...(part.state ? outcomeEntries(part.state, callId, timestamp) : [])];
}

/** What a finished tool call answered; nothing while it runs. */
function outcomeEntries(state: NonNullable<Part['state']>, callId: string | null, timestamp: string | null): ViewerEntry[] {
  const { status } = state;
  if (status !== 'completed' && status !== 'error') return [];
  const failed = status === 'error';
  const text = failed ? state.error?.message || resultText(state.content) : resultText(state.content);
  return [entry('user', timestamp, { type: 'tool_result', tool_use_id: callId, content: text || '', is_error: failed })];
}

function partEntries(part: Part, timestamp: string | null): ViewerEntry[] {
  if (part.type === 'text' && part.text) return [entry('assistant', timestamp, { type: 'text', text: part.text })];
  if (part.type === 'reasoning' && part.text) return [entry('assistant', timestamp, { type: 'thinking', thinking: part.text })];
  return part.type === 'tool' ? toolEntries(part, timestamp) : [];
}

function answerEntries(data: MessageData, timestamp: string | null): ViewerEntry[] {
  const out: ViewerEntry[] = [];
  for (const part of partsOf(data)) {
    if (part) out.push(...partEntries(part, timestamp));
  }
  // A turn the provider refused (limit, auth, outage) ends with an error and
  // often no content: show why, as Claude's transcripts do.
  if (data.error?.message) {
    out.push(entry('assistant', timestamp, { type: 'text', text: asText(data.error.message) }, { isApiErrorMessage: true }));
  }
  return out;
}

function rowEntries(row: ViewerRow): ViewerEntry[] {
  const data = messageData(row.data);
  const timestamp = iso(data.time?.created ?? row.time_created);
  if (row.type === 'user') return userEntries(data, timestamp);
  if (row.type === 'shell') return shellEntries(row.seq, data, timestamp);
  return row.type === 'assistant' ? answerEntries(data, timestamp) : [];
}

/**
 * Message rows ({ type, seq, time_created, data }) rewritten as the records the
 * viewer renders, the same way codex.toViewerEntries maps rollouts: one entry
 * per part, a tool call as a tool_use and its outcome as a tool_result keyed by
 * the same call id. What the CLI adds for the model (synthetic and system
 * messages, skills, compaction notes, turn ends) is left out.
 */
export function toViewerEntries(rows: Array<ViewerRow | null | undefined> | null | undefined): ViewerEntry[] {
  const out: ViewerEntry[] = [];
  for (const row of rows || []) {
    if (row) out.push(...rowEntries(row));
  }
  return out;
}
