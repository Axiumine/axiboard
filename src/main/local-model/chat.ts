// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One answer of the model, put together from the pieces Ollama sends as they
// are written: its words, the tools it calls and how long each part took. It is
// cut where it goes past a limit, and Ollama then stops writing.
import { fieldsOf, isList } from '../../common/unknown-values';
import type { Tool } from '../tool-schema';
import type { Endpoint } from './address';
import { isRemote } from './names';
import { problem } from './problem';
import { ask } from './wire';

/** A call as the model wrote it: nothing of it was checked. */
export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export type ChatMessage =
  | { role: 'system'; content: string }
  /** `images`: PNG or JPEG in base64, for a model that sees. */
  | { role: 'user'; content: string; images?: string[] }
  | { role: 'assistant'; content: string; calls?: readonly ToolCall[] }
  | { role: 'tool'; name: string; content: string };

export interface ChatRequest {
  model: string;
  messages: readonly ChatMessage[];
  tools?: readonly Tool[];
  /** A JSON schema the whole answer follows. */
  format?: object;
  /** Whether it reasons first: slower, and off unless it is asked for. */
  think?: boolean;
  /** How long Ollama keeps it in memory after this ("10m"). */
  keepAlive: string;
  /** The most it may write, in tokens. */
  maxTokens: number;
  /** After an answer that could not be read: the same words again would give the same one. */
  isSecondTry?: boolean;
}

export interface ChatAnswer {
  text: string;
  calls: ToolCall[];
  /** Most of what it was asked was read now: Ollama had kept none of it, or too little. */
  isReadAgain: boolean;
  /** It stopped at `maxTokens`. */
  isCut: boolean;
}

/** Said each time: with none, Ollama takes what its user set for every model, which may be more than the memory holds. */
const CONTEXT = 8192;
/** How many tokens the engine reads at once. Said each time too, as service.ts counts on it. */
export const BATCH = 1024;
const READ_AGAIN_MS = 2000;
const MAX_CHARS = 100_000;
const MAX_CALLS = 8;

const messageFor = (message: ChatMessage): object => {
  if (message.role === 'tool') return { role: 'tool', tool_name: message.name, content: message.content };
  if (message.role !== 'assistant') return message;
  const { role, content, calls = [] } = message;
  return { role, content, ...(calls.length && { tool_calls: calls.map(({ name, args }) => ({ function: { name, arguments: args } })) }) };
};

const toolFor = ({ name, description, inputSchema }: Tool): object => ({ type: 'function', function: { name, description, parameters: inputSchema } });

/** The body of /api/chat. The same request has the same beginning, to the letter: Ollama reads only what is new in it. */
export function bodyOf({ model, messages, tools, format, think = false, keepAlive, maxTokens, isSecondTry = false }: ChatRequest): object {
  return {
    model,
    stream: true,
    think,
    keep_alive: keepAlive,
    messages: messages.map(messageFor),
    ...(tools && { tools: tools.map(toolFor) }),
    ...(format && { format }),
    options: { temperature: isSecondTry ? 0.5 : 0, seed: 1, num_ctx: CONTEXT, num_batch: BATCH, num_predict: maxTokens },
  };
}

function callsIn(message: Record<string, unknown>): ToolCall[] {
  const { tool_calls: calls } = message;
  return (isList(calls) ? calls : []).map((call) => {
    const { name, arguments: args } = fieldsOf(fieldsOf(call).function);
    return { name: typeof name === 'string' ? name : '', args: fieldsOf(args) };
  });
}

/** By what Ollama says it had kept; a version that does not say it is judged by the time, as what it kept takes it a tenth of a second. */
function isReadAgain({ prompt_eval_count: all, prompt_eval_cached_count: kept, prompt_eval_duration: ns }: Record<string, unknown>): boolean {
  if (typeof all === 'number' && typeof kept === 'number') return kept < all / 2;
  return Number(ns ?? 0) > READ_AGAIN_MS * 1e6;
}

/** Asks, and gives the whole answer. `onText` hears it as it is written. */
export async function chat(endpoint: Endpoint, request: ChatRequest, { signal, onText }: { signal: AbortSignal; onText?: (soFar: string) => void }): Promise<ChatAnswer> {
  const answer: ChatAnswer = { text: '', calls: [], isReadAgain: false, isCut: false };
  for await (const piece of ask(endpoint, { path: '/api/chat', body: bodyOf(request), signal })) {
    if (isRemote(piece)) problem('cloud', 'The answer came from a server');
    const message = fieldsOf(piece.message);
    if (typeof message.content === 'string' && message.content) {
      answer.text += message.content;
      onText?.(answer.text);
    }
    answer.calls.push(...callsIn(message));
    if (answer.text.length > MAX_CHARS || answer.calls.length > MAX_CALLS) problem('too-long', 'The model does not stop');
    if (piece.done === true) return { ...answer, isReadAgain: isReadAgain(piece), isCut: piece.done_reason === 'length' };
  }
  return problem('failed', 'The answer has no end');
}
