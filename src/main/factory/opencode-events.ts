// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-events.ts: reads the stream of `opencode run --format json` as it comes, in pieces of any size. One JSON object per
// line: `step_start`, `text`, `tool_use`, `step_finish` (with the cost in USD and the tokens of the step), `retry` and `error`.
// Verified with OpenCode 2.4.3: an error event ends the run with exit code 1 (2.4.2 gave 0), so the events decide, never the code.
// What each kind of error means for the factory is worked out here too (classifyError).

import type { AgentErrorKind } from './agent-stage';

type Dict = Record<string, unknown>;

/** An `error` event of the stream. */
interface OpenCodeError {
  type: string;
  message: string;
  status: number | null;
  /** Milliseconds until the provider takes requests again, when it says so (the free limit of OpenCode does). */
  retryAfterMs: number | null;
}

interface OpenCodeUsage {
  input: number;
  cachedInput: number;
  output: number;
  reasoning: number;
}

/** What the stream has said so far. */
interface OpenCodeReading {
  /** Lines that were events of the stream (not a banner a login shell printed first). */
  events: number;
  /** Sum of the `step_finish` costs, in USD. */
  costUsd: number;
  usage: OpenCodeUsage;
  /** The text of the last step that wrote any: the answer of the model. */
  text: string;
  /** The last error event, or null. */
  error: OpenCodeError | null;
  /** The tool calls the permission rules refused, as "tool: what it asked for". */
  denials: string[];
  /** A step ended with the model's own stop (not a tool call or an error). */
  finished: boolean;
}

const MAX_MESSAGE = 300;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** The line as an event object, or null for anything else. */
function eventOf(line: string): Dict | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return isDict(parsed) && typeof parsed.type === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function errorOf(raw: unknown): OpenCodeError {
  const body = isDict(raw) ? raw : {};
  const message = typeof body.message === 'string' ? body.message : '';
  return {
    type: typeof body.type === 'string' ? body.type : 'unknown',
    message: message.slice(0, MAX_MESSAGE),
    status: typeof body.status === 'number' ? body.status : null,
    retryAfterMs: typeof body.retryAfterMs === 'number' && body.retryAfterMs > 0 ? body.retryAfterMs : null,
  };
}

/** "tool: what" for a tool call the rules refused, or null for any other call. */
function denialOf(part: Dict): string | null {
  const state = isDict(part.state) ? part.state : {};
  if (state.status !== 'error' || !/permission denied/i.test(String(state.error))) return null;
  const input = isDict(state.input) ? state.input : {};
  const what = [input.command, input.path, input.filePath, input.pattern].find((one) => typeof one === 'string');
  const tool = typeof part.tool === 'string' ? part.tool : 'unknown tool';
  return typeof what === 'string' ? `${tool}: ${what}` : tool;
}

/** Reads the lines as they come and keeps what the run has said: the cost and tokens added up, the answer, the last error. */
function createOpenCodeReader(): { push: (chunk: string) => void; end: () => void; reading: () => OpenCodeReading } {
  let pending = '';
  const usage: OpenCodeUsage = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };
  const state = { events: 0, costUsd: 0, text: '', error: null as OpenCodeError | null, denials: [] as string[], finished: false };
  let step: string[] = [];

  const finish = (part: Dict): void => {
    state.costUsd += num(part.cost);
    const tokens = isDict(part.tokens) ? part.tokens : {};
    const cache = isDict(tokens.cache) ? tokens.cache : {};
    usage.input += num(tokens.input);
    usage.cachedInput += num(cache.read);
    usage.output += num(tokens.output);
    usage.reasoning += num(tokens.reasoning);
    if (part.reason === 'stop') state.finished = true;
  };

  const take = (line: string): void => {
    const event = eventOf(line);
    if (event === null) return;
    state.events += 1;
    const part = isDict(event.part) ? event.part : {};
    if (event.type === 'step_start') step = [];
    else if (event.type === 'text' && typeof part.text === 'string') {
      step.push(part.text);
      state.text = step.join('');
    } else if (event.type === 'step_finish') finish(part);
    else if (event.type === 'error') state.error = errorOf(event.error);
    else if (event.type === 'tool_use') {
      const denied = denialOf(part);
      if (denied !== null) state.denials.push(denied);
    }
  };

  return {
    push(chunk) {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop() as string;
      lines.forEach(take);
    },
    end() {
      take(pending);
      pending = '';
    },
    reading: () => ({ ...state, usage: { ...usage }, denials: [...state.denials] }),
  };
}

interface Class {
  matches: (error: OpenCodeError) => boolean;
  kind: AgentErrorKind;
  message: (error: OpenCodeError, model: string) => string;
}

const statusIs = (error: OpenCodeError, ...codes: number[]): boolean => error.status !== null && codes.includes(error.status);

/** What each kind of error is, first match wins: quota and auth pause the provider, rate may be tried again. */
const CLASSES: Class[] = [
  { matches: (e) => e.type === 'provider.auth' || statusIs(e, 401, 403), kind: 'auth', message: () => 'OpenRouter did not accept the key. Save a valid key in the factory settings.' },
  { matches: (e) => e.type === 'provider.free-limit', kind: 'quota', message: () => 'The free usage limit of OpenCode is reached.' },
  { matches: (e) => e.type === 'provider.quota' || statusIs(e, 402), kind: 'quota', message: () => 'The OpenRouter account has no credit left for this model.' },
  {
    matches: (e) => e.type === 'provider.rate-limit' || statusIs(e, 429), kind: 'rate',
    message: () => 'OpenRouter is limiting the requests for this model (429). Try later, or use another model.',
  },
  { matches: (e) => e.type === 'provider.no-route', kind: 'other', message: (_e, model) => `OpenCode does not know the model ${model}. Choose another one.` },
  {
    matches: (e) => e.type === 'provider.invalid-output' || (e.status !== null && e.status >= 500), kind: 'transient',
    message: (e) => `The provider failed (${e.message || e.type}). Try again later, or use another model.`,
  },
];

/** Why a run failed, in plain words, and what kind of failure it is. */
function classifyError(error: OpenCodeError, model: string): { message: string; kind: AgentErrorKind } {
  const found = CLASSES.find((one) => one.matches(error));
  if (found !== undefined) return { message: found.message(error, model), kind: found.kind };
  return { message: `OpenCode stopped with an error: ${error.message || error.type}`, kind: 'other' };
}

export { classifyError, createOpenCodeReader };
export type { OpenCodeError, OpenCodeReading, OpenCodeUsage };
