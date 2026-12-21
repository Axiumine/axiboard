// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of a Claude Code transcript (one JSON object per
// line). A fork starts with a copy of the conversation it came from: those lines
// name it (`forkedFrom`) and are counted there, not here. An answer takes a line
// for each of its blocks, each with the tokens of the whole answer: they are
// counted once, by the answer's id.
import { targetsOf } from './targets';
import { countOf, isRecord, parseLine, recordOf, textOf, type LineReader, type Sink, type TokenCounts, type TranscriptOf } from './events';

/** The last answers read, with the tokens counted for each. */
type Counted = [id: string, tokens: TokenCounts][];

/** Blocks of one answer can have results of others between them, never many. */
const REMEMBERED = 16;
/** Most lines hold none of these: they are not worth parsing. */
const TELLS = ['"tool_use', '"tool_result"', '"usage"'];
/** What Claude Code writes itself, in place of an answer. */
const NOT_A_MODEL = '<synthetic>';
/** How a refused call answers: it did not fail, the user did not want it. */
const REFUSED = /^(?:The user doesn't want to|\[Request interrupted by user)/;

function tokensOf(usage: Record<string, unknown>): TokenCounts {
  const written = countOf(usage.cache_creation_input_tokens);
  const long = Math.min(written, countOf(recordOf(usage.cache_creation).ephemeral_1h_input_tokens));
  return {
    input: countOf(usage.input_tokens),
    output: countOf(usage.output_tokens),
    cacheRead: countOf(usage.cache_read_input_tokens),
    cacheWrite: written - long,
    cacheWriteLong: long,
  };
}

const minus = (a: TokenCounts, b: TokenCounts): TokenCounts => ({
  input: a.input - b.input,
  output: a.output - b.output,
  cacheRead: a.cacheRead - b.cacheRead,
  cacheWrite: a.cacheWrite - b.cacheWrite,
  cacheWriteLong: a.cacheWriteLong - b.cacheWriteLong,
});
const isNothing = (tokens: TokenCounts): boolean => Object.values(tokens).every(count => count === 0);

/** The text a result starts with: only read, to tell a refusal from a failure. */
function startOf(content: unknown): string {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? textOf(recordOf(content[0]).text) : '';
}

function stateOf(block: Record<string, unknown>, entry: Record<string, unknown>): 'ok' | 'error' | 'stopped' {
  if (recordOf(entry.toolUseResult).interrupted === true || REFUSED.test(startOf(block.content))) return 'stopped';
  return block.is_error === true ? 'error' : 'ok';
}

class ClaudeReader implements LineReader {
  readonly #sink: Sink;
  readonly #agent: string | null;
  readonly #counted: Counted;

  constructor(sink: Sink, { agent }: TranscriptOf, saved: unknown) {
    const { counted } = recordOf(saved);
    this.#sink = sink;
    this.#agent = agent;
    this.#counted = Array.isArray(counted) ? counted as Counted : [];
  }

  line(text: string): void {
    if (!TELLS.some(word => text.includes(word))) return;
    const entry = parseLine(text);
    const at = textOf(entry?.timestamp);
    if (!entry || !at || entry.forkedFrom) return;
    const message = recordOf(entry.message);
    if (entry.type === 'assistant') this.#readAnswer(message, at);
    const blocks: unknown[] = Array.isArray(message.content) ? message.content : [];
    for (const block of blocks.filter(isRecord)) this.#readBlock(block, entry, at);
  }

  state(): unknown {
    return { counted: this.#counted };
  }

  #readAnswer({ id, model, usage }: Record<string, unknown>, at: string): void {
    if (!isRecord(usage) || typeof model !== 'string' || model === NOT_A_MODEL) return;
    const tokens = tokensOf(usage);
    const fast = usage.speed === 'fast' && { fast: true };
    const before = this.#counted.find(([known]) => known === id);
    if (!before) {
      this.#counted.push([textOf(id), tokens]);
      if (this.#counted.length > REMEMBERED) this.#counted.shift();
      this.#sink({ kind: 'usage', at, model, tokens, responses: 1, ...fast });
      return;
    }
    const more = minus(tokens, before[1]);
    before[1] = tokens;
    if (!isNothing(more)) this.#sink({ kind: 'usage', at, model, tokens: more, responses: 0, ...fast });
  }

  #readBlock(block: Record<string, unknown>, entry: Record<string, unknown>, at: string): void {
    if (block.type === 'tool_use') {
      const tool = textOf(block.name);
      this.#sink({ kind: 'call', id: textOf(block.id), at, tool, targets: targetsOf(tool, block.input), agent: textOf(entry.agentId) || this.#agent });
    } else if (block.type === 'tool_result') {
      this.#sink({ kind: 'result', id: textOf(block.tool_use_id), at, state: stateOf(block, entry) });
    }
  }
}

export const claudeReader = (sink: Sink, whose: TranscriptOf, saved?: unknown): LineReader => new ClaudeReader(sink, whose, saved);
