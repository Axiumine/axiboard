// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions and the tokens of a Claude Code transcript (one JSON object per
// line). A fork starts with a copy of the conversation it came from, which is
// counted there, not here: a line `derived-from` says which one it is, and the
// answers that are in it too are the copy (older versions say it on each line,
// `forkedFrom`). An answer takes a line for each of its blocks, each with the
// tokens of the whole answer: they are counted once, by the answer's id.
import { targetsOf } from './targets';
import { countOf, isRecord, parseLine, partText, recordOf, sizeOf, textOf, type LineReader, type Sink, type TokenCounts, type TranscriptOf } from './events';
import { isList } from '../../common/unknown-values';

/** The last answers read, with the tokens counted for each. */
type Counted = [id: string, tokens: TokenCounts][];

/** Blocks of one answer can have results of others between them, never many. */
const REMEMBERED = 16;
/** Most lines hold none of these: they are not worth parsing. */
const TELLS = ['"tool_use', '"tool_result"', '"usage"', '"derived-from"'];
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
const isNothing = (tokens: TokenCounts): boolean => Object.values<number>({ ...tokens }).every((count) => count === 0);

/** The text a result starts with: only read, to tell a refusal from a failure. */
function startOf(content: unknown): string {
  if (typeof content === 'string') return content;
  // The first that has any: a block of a later version may come before the text.
  return isList(content) ? (content.map(partText).find((text) => text !== '') ?? '') : '';
}

function stateOf(block: Record<string, unknown>, entry: Record<string, unknown>): 'ok' | 'error' | 'stopped' {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored fixed phrases, with nothing repeated
  if (recordOf(entry.toolUseResult).interrupted === true || REFUSED.test(startOf(block.content))) return 'stopped';
  return block.is_error === true ? 'error' : 'ok';
}

/** The sessions a transcript says it comes from, without itself: one that was compacted or resumed names itself. */
function originsOf(entry: Record<string, unknown>): string[] {
  const sessions = isList(entry.sessions) ? entry.sessions : [];
  return sessions.map((session) => textOf(recordOf(session).id)).filter((id) => id !== '' && id !== entry.sessionId);
}

class ClaudeReader implements LineReader {
  readonly #sink: Sink;
  readonly #agent: string | null;
  readonly #counted: Counted;
  readonly #answersIn: NonNullable<TranscriptOf['answersIn']>;
  /** Where the copy this transcript starts with comes from; none once an answer of its own is met. */
  #origins: string[];
  #copied: ReadonlySet<string> | null = null;

  constructor(sink: Sink, { agent, copyOf, answersIn = () => new Set() }: TranscriptOf, saved: unknown) {
    const { counted, origins } = recordOf(saved);
    this.#sink = sink;
    this.#agent = agent;
    this.#counted = Array.isArray(counted) ? (counted as Counted) : [];
    this.#answersIn = answersIn;
    this.#origins = Array.isArray(origins) ? (origins as string[]) : [copyOf ?? ''].filter(Boolean);
  }

  line(text: string): void {
    if (!TELLS.some((word) => text.includes(word))) return;
    const entry = parseLine(text);
    if (!entry) return;
    if (entry.type === 'derived-from') this.#origins.push(...originsOf(entry));
    else if (textOf(entry.timestamp) && !this.#isCopy(entry)) this.#readMessage(entry, textOf(entry.timestamp));
  }

  #readMessage(entry: Record<string, unknown>, at: string): void {
    const message = recordOf(entry.message);
    if (entry.type === 'assistant') this.#readAnswer(message, at);
    const blocks = isList(message.content) ? message.content : [];
    for (const block of blocks.filter(isRecord)) this.#readBlock(block, entry, at);
  }

  state(): unknown {
    return { counted: this.#counted, origins: this.#origins };
  }

  /** Whether an answer is of the conversation this one was copied from. The copy comes first: it is over at the first answer that is not. */
  #isCopy({ type, message, forkedFrom }: Record<string, unknown>): boolean {
    if (forkedFrom) return true;
    if (type !== 'assistant' || !this.#origins.length) return false;
    this.#copied ??= new Set(this.#origins.flatMap((origin) => [...this.#answersIn(origin)]));
    if (this.#copied.has(textOf(recordOf(message).id))) return true;
    this.#origins = [];
    return false;
  }

  #readAnswer({ id, model, usage }: Record<string, unknown>, at: string): void {
    if (!isRecord(usage) || typeof model !== 'string' || model === NOT_A_MODEL) return;
    const tokens = tokensOf(usage);
    const fast = usage.speed === 'fast' && { fast: true };
    const before = this.#counted.find(([known]) => known === id);
    if (!before) {
      this.#counted.push([textOf(id), tokens]);
      if (this.#counted.length > REMEMBERED) this.#counted.shift();
      this.#sink({ kind: 'usage', at, model, tokens, responses: 1, answer: textOf(id), ...fast });
      return;
    }
    const counted = before[1];
    const more = minus(tokens, counted);
    before[1] = tokens;
    if (!isNothing(more)) this.#sink({ kind: 'usage', at, model, tokens: more, responses: 0, before: counted, answer: textOf(id), ...fast });
  }

  #readBlock(block: Record<string, unknown>, entry: Record<string, unknown>, at: string): void {
    if (block.type === 'tool_use') {
      const tool = textOf(block.name);
      const answer = textOf(recordOf(entry.message).id);
      this.#sink({
        kind: 'call',
        id: textOf(block.id),
        at,
        tool,
        targets: targetsOf(tool, block.input),
        agent: textOf(entry.agentId) || this.#agent,
        ...(answer && { answer }),
      });
    } else if (block.type === 'tool_result') {
      // What the model got: not `toolUseResult`, which can hold more than that.
      const outputChars = sizeOf(block.content);
      this.#sink({ kind: 'result', id: textOf(block.tool_use_id), at, state: stateOf(block, entry), ...(outputChars !== undefined && { outputChars }) });
    }
  }
}

export const claudeReader = (sink: Sink, whose: TranscriptOf, saved?: unknown): LineReader => new ClaudeReader(sink, whose, saved);
