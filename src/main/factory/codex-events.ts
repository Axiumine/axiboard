// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-events.ts: reads the events `codex exec --json` prints, one JSON object a line: the thread the run opened (its id
// is what a later round resumes), the last message of the model (the structured answer is its text), the tokens of the turn,
// and why a turn failed. Types of events it does not know, and the items of type `error` (a warning of the user's own
// configuration, not a failure of the run), are ignored. The commands the sandbox refused are a hint only (`denials`):
// unlike Claude Code's list of refused tool calls, nothing here is reliable enough to decide anything by itself.

import type { AgentErrorKind } from './agent-stage';
import { isDict, num } from './stage-stream';
import type { Dict } from './stage-stream';

interface CodexUsage {
  input: number;
  cachedInput: number;
  output: number;
  reasoning: number;
}

/** What the events of a run come down to. */
interface CodexRead {
  threadId: string | null;
  /** The text of the last message of the model. */
  message: string | null;
  usage: CodexUsage | null;
  /** The turn ended well. */
  completed: boolean;
  /** Why the turn failed, in the CLI's words; null when it did not. */
  failure: string | null;
  denials: string[];
}

const MAX_COMMAND_CHARS = 200;
const REFUSED = /operation not permitted/i;
const REJECTED = /reject command/i;

/** A text field of an object, or null. */
function textOf(source: unknown, key: string): string | null {
  const value = isDict(source) ? source[key] : undefined;
  return typeof value === 'string' && value !== '' ? value : null;
}

function usageOf(raw: unknown): CodexUsage {
  const usage = isDict(raw) ? raw : {};
  return {
    input: num(usage.input_tokens),
    cachedInput: num(usage.cached_input_tokens),
    output: num(usage.output_tokens),
    reasoning: num(usage.reasoning_output_tokens),
  };
}

/** The command of a finished item that the sandbox refused, as `Shell: <command>`; null for any other item. */
function refusedCommand(item: Dict): string | null {
  if (item.type !== 'command_execution' || !REFUSED.test(textOf(item, 'aggregated_output') ?? '')) return null;
  return `Shell: ${(textOf(item, 'command') ?? 'a command').slice(0, MAX_COMMAND_CHARS)}`;
}

/** The lines of stderr that say the approval policy rejected a command (Codex prints no item for it). */
function rejectionsIn(stderr: string): string[] {
  return stderr.split('\n').filter((line) => REJECTED.test(line)).map(() => 'Shell: a command that needed an approval');
}

/** Why a run failed, from the CLI's words: what to do about it depends on it (wait, pause the provider, or fail the job). */
function errorKindOf(text: string): AgentErrorKind {
  if (/quota|usage limit|billing|out of credits|insufficient[_ ]funds/i.test(text)) return 'quota';
  if (/retry limit|rate[ _-]?limit|too many requests|\b429\b/i.test(text)) return 'rate';
  if (/\b401\b|\b403\b|unauthorized|not logged in|\blog ?in\b|\bsign ?in\b|invalid api key|incorrect api key|authenticat/i.test(text)) return 'auth';
  if (/high demand|\b5\d\d\b|temporar|overloaded|unavailable|disconnected|connection|network|timed? ?out|econn|etimedout/i.test(text)) return 'transient';
  return 'other';
}

/** What is known of a run while its events come: what they say, the first error line (it counts only when no turn ended), who to tell of the thread. */
interface Reading {
  read: CodexRead;
  reported: string | null;
  onThread: ((id: string) => void) | undefined;
}

/** One finished item: the model's message, or a command the sandbox refused. */
function takeItem(state: Reading, found: unknown): void {
  if (!isDict(found)) return;
  if (found.type === 'agent_message') state.read.message = textOf(found, 'text') ?? state.read.message;
  const refused = refusedCommand(found);
  if (refused !== null) state.read.denials.push(refused);
}

function takeThread(state: Reading, event: Dict): void {
  const id = textOf(event, 'thread_id');
  if (id !== null && state.read.threadId === null) state.onThread?.(id);
  state.read.threadId = id ?? state.read.threadId;
}

/** What each type of event does to what is known; a type that is not here is ignored. */
const TAKE = new Map<string, (state: Reading, event: Dict) => void>([
  ['thread.started', takeThread],
  ['item.completed', (state, event) => takeItem(state, event.item)],
  ['turn.completed', (state, event) => { state.read.completed = true; state.read.usage = usageOf(event.usage); }],
  ['turn.failed', (state, event) => { state.read.failure ??= textOf(event.error, 'message') ?? 'The turn failed.'; }],
  ['error', (state, event) => { state.reported ??= textOf(event, 'message'); }],
]);

/** The line as an event (an object), or null for anything else. */
function eventOf(line: string): Dict | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return isDict(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Reads the lines of a stream as they come, in pieces of any size; `onThread` hears of the thread the first time it is named. */
function createCodexReader(onThread?: (id: string) => void): { push: (chunk: string) => void; result: () => CodexRead } {
  let pending = '';
  const state: Reading = { read: { threadId: null, message: null, usage: null, completed: false, failure: null, denials: [] }, reported: null, onThread };
  const take = (line: string): void => {
    const event = eventOf(line);
    if (event !== null && typeof event.type === 'string') TAKE.get(event.type)?.(state, event);
  };
  return {
    push(chunk) {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop() as string;
      lines.forEach(take);
    },
    result() {
      take(pending);
      pending = '';
      const { read } = state;
      return { ...read, failure: read.failure ?? (read.completed ? null : state.reported) };
    },
  };
}

export { createCodexReader, errorKindOf, rejectionsIn };
export type { CodexRead, CodexUsage };
