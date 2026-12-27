// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of an OpenCode session, from the messages of its
// database (harnesses/opencode.ts reads them). It keeps when each tool ran and
// what each answer cost. A command the user ran in the session is not an action
// of the agent's.
import { toolCall } from '../harnesses/opencode-tool-names';
import { targetsOf } from './targets';
import { countOf, isRecord, recordOf, sizeOf, textOf, type Sink, type TranscriptOf } from './events';
import { isList } from '../../common/unknown-values';

export interface OpencodeMessage {
  id: string;
  type: string;
  seq: number;
  time_created: number;
  data: object;
}

const iso = (ms: unknown, otherwise: number): string => new Date(countOf(ms) || otherwise).toISOString();
const ENDS: Record<string, 'ok' | 'error'> = { completed: 'ok', error: 'error' };

function readUsage(data: Record<string, unknown>, at: string, sink: Sink): void {
  const tokens = recordOf(data.tokens);
  const cache = recordOf(tokens.cache);
  const model = textOf(recordOf(data.model).id);
  const counts = {
    input: countOf(tokens.input),
    output: countOf(tokens.output) + countOf(tokens.reasoning),
    cacheRead: countOf(cache.read),
    cacheWrite: countOf(cache.write),
    cacheWriteLong: 0,
  };
  if (!model || Object.values(counts).every((count) => count === 0)) return;
  sink({ kind: 'usage', at, model, tokens: counts, responses: 1, ...(typeof data.cost === 'number' && { costUsd: data.cost }) });
}

function readTool(part: Record<string, unknown>, message: OpencodeMessage, { agent, sink }: TranscriptOf & { sink: Sink }): void {
  const { name, input } = toolCall({ name: textOf(part.name), state: recordOf(part.state) });
  const time = recordOf(part.time);
  const id = textOf(part.id);
  const at = iso(time.created, message.time_created);
  sink({ kind: 'call', id, at, tool: name === 'apply_patch' ? 'Edit' : name, targets: targetsOf(name, input), agent });
  const { status: said, content, error } = recordOf(part.state);
  const status = textOf(said);
  const state = Object.hasOwn(ENDS, status) ? ENDS[status] : undefined;
  if (!state) return;
  // A call that failed answers with its error.
  const outputChars = sizeOf(textOf(recordOf(error).message) || content);
  sink({ kind: 'result', id, at: iso(time.completed, Date.parse(at)), state, ...(outputChars !== undefined && { outputChars }) });
}

export function readOpencodeMessages(messages: readonly OpencodeMessage[], sink: Sink, { agent }: TranscriptOf): void {
  for (const message of messages) {
    if (message.type !== 'assistant') continue;
    const data = recordOf(message.data);
    readUsage(data, iso(recordOf(data.time).created, message.time_created), sink);
    const parts = isList(data.content) ? data.content : [];
    for (const part of parts.filter(isRecord)) {
      if (part.type === 'tool') readTool(part, message, { agent, sink });
    }
  }
}
