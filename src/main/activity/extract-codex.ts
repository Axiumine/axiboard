// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of a Codex rollout. Codex tells an action twice:
// as the model asked for it (`response_item`, often a script that runs several
// commands) and as what was done (`event_msg` with an `item_completed`: each
// command with its exit code and its duration). What was done wins: a call is
// kept as the model wrote it only when nothing completed before its answer, as
// in the rollouts of older versions. Tools are named as Claude Code names them.
import { keep, patchedFiles, targetsOf, withoutDocuments } from './targets';
import { countOf, isRecord, parseLine, partText, recordOf, sizeOf, textOf, type CallEvent, type LineReader, type ResultEvent, type Sink, type TokenCounts, type TranscriptOf } from './events';
import { isList } from '../../common/unknown-values';

interface Totals {
  input: number;
  cached: number;
  written: number;
  output: number;
}

interface CodexState {
  model: string;
  /** When the thread began, if it is a fork: it starts with a copy of the other's conversation. */
  forkedAt: number | null;
  totals: Totals | null;
  /** Calls with no answer yet. */
  waiting: CallEvent[];
  /** Calls told by an item with their own id, whose answer is still to come: it says what the model got. */
  told: string[];
}

/** The answers that can be on their way at once are few. */
const REMEMBERED = 16;

/** The copy a fork starts with is written at once, before any model could answer. */
const COPY_MS = 1000;
/** The tools that run a command. */
const RUNNERS: ReadonlySet<string> = new Set(['exec_command', 'shell', 'shell_command', 'local_shell', 'container.exec']);
/** What Codex also tells as items, once done: a command, a patch, a script that runs others. */
const TOLD_TWICE: ReadonlySet<string> = new Set(['Bash', 'Edit', 'exec']);
const SHELL = /(?:^|[\\/])(?:ba|z|da|fi)?sh$/;

/** The command as it was written, without the shell Codex runs it in. */
function commandOf(command: unknown): string {
  if (typeof command === 'string') return withoutDocuments(command);
  if (!isList(command)) return '';
  const words = command.map(textOf);
  return withoutDocuments(SHELL.test(words[0] ?? '') && words.length === 3 ? words.slice(2).join(' ') : words.join(' '));
}

function argumentsOf(given: unknown): unknown {
  if (typeof given !== 'string') return given;
  return parseLine(given) ?? given;
}

/** A call as the model wrote it. */
function callOf(payload: Record<string, unknown>, at: string, agent: string | null): CallEvent {
  const name = textOf(payload.name);
  const given = argumentsOf(payload.input ?? payload.arguments);
  const fields = recordOf(given);
  const call = { kind: 'call' as const, id: textOf(payload.call_id), at, agent };
  if (name === 'apply_patch') return { ...call, tool: 'Edit', targets: patchedFiles(textOf(given) || textOf(fields.input)).map(keep) };
  if (name === 'exec') return { ...call, tool: name, targets: [keep(textOf(given))] };
  if (RUNNERS.has(name)) return { ...call, tool: 'Bash', targets: [keep(textOf(given) || commandOf(fields.command ?? fields.cmd))] };
  return { ...call, tool: name, targets: targetsOf(name, given) };
}

const outputText = (output: unknown): string => {
  if (typeof output === 'string') return output;
  return isList(output) ? output.map(partText).join('\n') : '';
};

/** Whether the answer says the command failed: an exit code that is not 0. */
function failed(output: unknown): boolean {
  const text = outputText(output);
  const said = /"exit_code":\s*(\d+)|(?:[Ee]xit code:?|exited with code)\s+(\d+)/.exec(text.slice(0, 4000));
  return Number(said?.[1] ?? said?.[2] ?? 0) !== 0;
}

function durationOf(duration: unknown): number | undefined {
  if (!isRecord(duration)) return undefined;
  return Math.round(countOf(duration.secs) * 1000 + countOf(duration.nanos) / 1e6);
}

/** The files of a change, as a list or by their paths. */
function changedFiles(changes: unknown): string[] {
  const files = isList(changes) ? changes.map((change) => textOf(recordOf(change).path)) : Object.keys(recordOf(changes));
  return files.filter(Boolean).map(keep);
}

const DONE: Record<string, (item: Record<string, unknown>) => { tool: string; targets: string[] }> = {
  CommandExecution: (item) => ({ tool: 'Bash', targets: [keep(commandOf(item.command))] }),
  McpToolCall: (item) => ({ tool: `mcp__${textOf(item.server)}__${textOf(item.tool)}`, targets: [''] }),
  FileChange: (item) => ({ tool: 'Edit', targets: changedFiles(item.changes) }),
  WebSearch: (item) => ({ tool: 'WebSearch', targets: [keep(textOf(item.query))] }),
};

function endOf(item: Record<string, unknown>): 'ok' | 'error' | 'stopped' {
  if (item.status === 'declined') return 'stopped';
  return item.status === 'failed' || countOf(item.exit_code) !== 0 || (typeof item.exit_code === 'number' && item.exit_code < 0) ? 'error' : 'ok';
}

/** What an item kept of its own answer: a command's output, or the content of an MCP tool's result. */
function answerOfItem({ aggregated_output: command, result }: Record<string, unknown>): unknown {
  return command ?? (typeof result === 'string' ? result : recordOf(recordOf(result).Ok ?? result).content);
}

const iso = (ms: unknown, otherwise: string): string => (countOf(ms) ? new Date(countOf(ms)).toISOString() : otherwise);

/** What an item did, as a call and its result; nothing for an item that is no action (a message, a thought). */
function doneEvents(payload: Record<string, unknown>, at: string, agent: string | null): [CallEvent, ResultEvent] | null {
  const item = recordOf(payload.item);
  const type = textOf(item.type);
  const read = Object.hasOwn(DONE, type) ? DONE[type] : undefined;
  if (!read) return null;
  const id = textOf(item.id);
  const durationMs = durationOf(item.duration);
  const outputChars = sizeOf(answerOfItem(item));
  return [
    { kind: 'call', id, at: iso(payload.started_at_ms, at), agent, ...read(item) },
    {
      kind: 'result',
      id,
      at: iso(payload.completed_at_ms, at),
      state: endOf(item),
      ...(durationMs !== undefined && { durationMs }),
      ...(outputChars !== undefined && { outputChars }),
    },
  ];
}

const totalsOf = (usage: Record<string, unknown>): Totals => ({
  input: countOf(usage.input_tokens),
  cached: countOf(usage.cached_input_tokens),
  written: countOf(usage.cache_write_input_tokens),
  output: countOf(usage.output_tokens),
});

const since = (before: Totals, now: Totals): Totals => ({
  input: now.input - before.input,
  cached: now.cached - before.cached,
  written: now.written - before.written,
  output: now.output - before.output,
});

/** Codex counts what it read from the cache, and wrote to it, among the input. */
const tokensOf = ({ input, cached, written, output }: Totals): TokenCounts => ({
  input: Math.max(0, input - cached - written),
  output,
  cacheRead: cached,
  cacheWrite: written,
  cacheWriteLong: 0,
});

class CodexReader implements LineReader {
  readonly #sink: Sink;
  readonly #agent: string | null;
  readonly #state: CodexState;

  constructor(sink: Sink, { agent }: TranscriptOf, saved: unknown) {
    this.#sink = sink;
    this.#agent = agent;
    this.#state = { model: '', forkedAt: null, totals: null, waiting: [], told: [], ...recordOf(saved) };
  }

  line(text: string): void {
    const entry = parseLine(text);
    const at = textOf(entry?.timestamp);
    if (!entry || !at) return;
    const payload = recordOf(entry.payload);
    if (entry.type === 'session_meta') this.#readStart(payload, at);
    else if (entry.type === 'turn_context') this.#state.model = textOf(payload.model) || this.#state.model;
    else if (this.#isCopied(at)) return;
    else if (entry.type === 'response_item') this.#readItem(payload, at);
    else if (entry.type === 'event_msg') this.#readEvent(payload, at);
  }

  state(): unknown {
    return this.#state;
  }

  #readStart(payload: Record<string, unknown>, at: string): void {
    if (payload.forked_from_id && this.#state.forkedAt === null) this.#state.forkedAt = Date.parse(at);
  }

  #isCopied(at: string): boolean {
    return this.#state.forkedAt !== null && Date.parse(at) - this.#state.forkedAt < COPY_MS;
  }

  #readItem(payload: Record<string, unknown>, at: string): void {
    const type = textOf(payload.type);
    if (type === 'custom_tool_call' || type === 'function_call') this.#state.waiting.push(callOf(payload, at, this.#agent));
    else if (type === 'custom_tool_call_output' || type === 'function_call_output') this.#readAnswer(payload, at);
  }

  #readAnswer(payload: Record<string, unknown>, at: string): void {
    const call = this.#state.waiting.find(({ id }) => id === payload.call_id);
    const outputChars = sizeOf(payload.output);
    if (!call) {
      this.#readLate(textOf(payload.call_id), at, outputChars);
      return;
    }
    this.#state.waiting = this.#state.waiting.filter((other) => other !== call);
    this.#sink(call);
    this.#sink({ kind: 'result', id: call.id, at, state: failed(payload.output) ? 'error' : 'ok', ...(outputChars !== undefined && { outputChars }) });
  }

  /** The answer of a call already told by its item: only its size is new. A script's answer has no item of its own. */
  #readLate(id: string, at: string, outputChars: number | undefined): void {
    if (outputChars !== undefined && this.#state.told.includes(id)) this.#sink({ kind: 'output', id, at, outputChars });
  }

  #readEvent(payload: Record<string, unknown>, at: string): void {
    if (payload.type === 'item_completed') this.#readDone(payload, at);
    else if (payload.type === 'token_count') this.#readTokens(recordOf(payload.info), at);
  }

  /** An item that completed is the work of the calls that wait: they are not told again. */
  #readDone(payload: Record<string, unknown>, at: string): void {
    const events = doneEvents(payload, at, this.#agent);
    if (!events) return;
    const [{ id }] = events;
    if (this.#state.waiting.some((call) => call.id === id && TOLD_TWICE.has(call.tool))) this.#state.told = [...this.#state.told, id].slice(-REMEMBERED);
    this.#state.waiting = this.#state.waiting.filter(({ tool }) => !TOLD_TWICE.has(tool));
    events.forEach(this.#sink);
  }

  /** The total only grows: what is new in it is the last answer's, also when an answer was told twice. */
  #readTokens(info: Record<string, unknown>, at: string): void {
    if (!isRecord(info.total_token_usage)) return;
    const { model, totals: before } = this.#state;
    const total = totalsOf(info.total_token_usage);
    this.#state.totals = total;
    const last = before && total.input >= before.input ? since(before, total) : totalsOf(recordOf(info.last_token_usage));
    if (last.input + last.output > 0 && model) this.#sink({ kind: 'usage', at, model, tokens: tokensOf(last), responses: 1 });
  }
}

export const codexReader = (sink: Sink, whose: TranscriptOf, saved?: unknown): LineReader => new CodexReader(sink, whose, saved);
