// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One action read again from its transcript, for whoever looks into it: what the
// tool was given and what it answered, which the database does not keep. Both
// are cut and their secrets masked before they leave the worker that reads them
// (transcript-ops.ts). Nothing is saved.
import { scanLines } from '../jsonl-scan';
import { isRecord, parseLine, recordOf, textOf } from './events';
import type { OpencodeMessage } from './extract-opencode';
import { redact } from './redact';
import { OPENCODE } from './sources';
import { isList } from '../../common/unknown-values';

export interface ActionText {
  /** The arguments as JSON, or the script of a tool that takes one; null when the transcript no longer has it. */
  input: string | null;
  output: string | null;
}

/** How much of each is given: its start and its end, where an error usually is. */
const HEAD = 3000;
const TAIL = 3000;

/** What is looked at beyond what is given, so that a secret on the edge is seen whole. */
const EDGE = 500;

function shown(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  if (text.length <= HEAD + TAIL) return redact(text);
  // An answer can be megabytes long: only what is given is looked at.
  const start = redact(text.slice(0, HEAD + EDGE)).slice(0, HEAD);
  const end = redact(text.slice(-(TAIL + EDGE))).slice(-TAIL);
  return `${start}\n[… ${text.length - HEAD - TAIL} characters left out …]\n${end}`;
}

/** The text of a result's content, which may be in parts. */
function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!isList(content)) return JSON.stringify(content ?? '');
  return content.map((part) => textOf(recordOf(part).text) || `[${textOf(recordOf(part).type) || 'part'}]`).join('\n');
}

type Found = Partial<ActionText>;

/** The first of these fields that is there. */
const firstOf = (record: Record<string, unknown>, names: readonly string[]): unknown => names.map((name) => record[name]).find((value) => value !== undefined && value !== null) ?? '';

function inClaude(entry: Record<string, unknown>, callId: string): Found {
  const { content } = recordOf(entry.message);
  const blocks: unknown[] = Array.isArray(content) ? content : [];
  for (const block of blocks.filter(isRecord)) {
    if (block.type === 'tool_use' && block.id === callId) return { input: shown(block.input) };
    if (block.type === 'tool_result' && block.tool_use_id === callId) return { output: shown(contentText(block.content)) };
  }
  return {};
}

function inCodex({ payload }: Record<string, unknown>, callId: string): Found {
  const { item, ...told } = recordOf(payload);
  const done = recordOf(item);
  if (done.id === callId) return { input: shown(firstOf(done, ['command', 'arguments', 'changes', 'query'])), output: shown(firstOf(done, ['aggregated_output', 'result'])) };
  if (told.call_id !== callId) return {};
  return 'output' in told ? { output: shown(contentText(told.output)) } : { input: shown(firstOf(told, ['input', 'arguments'])) };
}

function readFile(path: string, callId: string, find: (entry: Record<string, unknown>, callId: string) => Found): ActionText {
  const found: ActionText = { input: null, output: null };
  const read = (line: string): boolean => {
    if (!line.includes(callId)) return true;
    Object.assign(found, find(recordOf(parseLine(line)), callId));
    return found.input === null || found.output === null;
  };
  const { tail, stopped } = scanLines(path, 0, read);
  if (!stopped) read(tail);
  return found;
}

/** What reads a session of OpenCode's database. */
export interface MessagesSource {
  readMessagesSince?(sessionId: string, cursor: number): { messages: OpencodeMessage[] };
}

function readMessages(source: MessagesSource, sessionId: string, callId: string): ActionText {
  const messages = source.readMessagesSince?.(sessionId, 0).messages ?? [];
  const parts = messages.flatMap(({ data }) => {
    const { content } = recordOf(data);
    return Array.isArray(content) ? (content as unknown[]) : [];
  });
  const state = recordOf(parts.filter(isRecord).find((part) => part.id === callId)?.state);
  if (state.input === undefined) return { input: null, output: null };
  const failure = textOf(recordOf(state.error).message);
  return { input: shown(state.input), output: state.content === undefined && !failure ? null : shown(failure || contentText(state.content)) };
}

/** What an action was given and answered; `path` is where its session's transcript is (activity_files). */
export function readActionText(source: MessagesSource, { path, cli, callId }: { path: string; cli: string; callId: string }): ActionText {
  if (path.startsWith(OPENCODE)) return readMessages(source, path.slice(OPENCODE.length), callId);
  return readFile(path, callId, cli === 'codex' ? inCodex : inClaude);
}
