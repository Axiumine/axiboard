// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the readers of the transcripts (extract-*.ts) give to the store: a tool
// call, how it ended, the tokens of an answer. A call and its result may be read
// at different times, so they are two events with the same id.
import type { ActionState } from '../../../shared/src/activity-types';
import { isList } from '../../common/unknown-values';

export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
  /** Written for five minutes (and by the CLIs that do not say for how long), and for one hour. */
  cacheWrite: number;
  cacheWriteLong: number;
}

export interface CallEvent {
  kind: 'call';
  id: string;
  /** ISO time. */
  at: string;
  tool: string;
  /** One action for each: a patch of three files is three. */
  targets: string[];
  agent: string | null;
  /** The answer it is in, when the CLI names it. */
  answer?: string;
}

export interface ResultEvent {
  kind: 'result';
  id: string;
  at: string;
  state: Exclude<ActionState, 'open'>;
  /** When the CLI says it; otherwise it is the time between the two events. */
  durationMs?: number;
  /** The characters of what the tool gave back (sizeOf); null when the project does not keep them. */
  outputChars?: number | null;
}

/** The size of an answer that comes after its call was already told as ended (Codex): only the size is added. */
export interface OutputEvent {
  kind: 'output';
  id: string;
  at: string;
  outputChars: number | null;
}

export interface UsageEvent {
  kind: 'usage';
  at: string;
  model: string;
  tokens: TokenCounts;
  /** 0 when it corrects an answer that was already counted. */
  responses: 0 | 1;
  /** What was counted of the answer before this correction: a long prompt has a price of its own. */
  before?: TokenCounts;
  /** The answer, when the CLI names it. */
  answer?: string;
  /** The CLI's own figure, when it gives one. */
  costUsd?: number;
  /** The answer was asked for in the faster, dearer mode. */
  fast?: boolean;
}

export type ActivityEvent = CallEvent | ResultEvent | OutputEvent | UsageEvent;
export type Sink = (event: ActivityEvent) => void;

/** Reads a transcript line by line; what it must remember for the next read is `state()`, kept as JSON. */
export interface LineReader {
  line(text: string): void;
  state(): unknown;
}

/** What says whose a transcript is. */
export interface TranscriptOf {
  /** The subagent that wrote it, or null for the session itself. */
  agent: string | null;
  /** Another transcript this one is known to start with a copy of. */
  copyOf?: string;
  /** The ids of the answers in another transcript, by its session's id or as `copyOf` names it: none when it is not there. */
  answersIn?: (origin: string) => ReadonlySet<string>;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
/** A count of tokens: zero for anything that is not one. */
export const countOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** The block types that are text; a part without a type is one too. */
const TEXT_PARTS: ReadonlySet<unknown> = new Set([undefined, 'text', 'input_text', 'output_text', 'summary_text']);
/** The text of a part of an answer. A block of a type nobody knows yet may have a `text` that is not the answer's. */
export function partText(part: unknown): string {
  const { type, text } = recordOf(part);
  return TEXT_PARTS.has(type) ? textOf(text) : '';
}

/**
 * The size of an answer, the only thing kept of it: the characters of its text as the transcript has it. An output the CLI
 * cut, or saved aside with a preview, counts as what is there; a part that is no text (an image) counts for nothing.
 * Undefined when there is no answer to measure.
 */
export function sizeOf(content: unknown): number | undefined {
  if (typeof content === 'string') return content.length;
  return isList(content) ? content.reduce<number>((sum, part) => sum + partText(part).length, 0) : undefined;
}

/** The same events with no size of an answer: of a project that does not keep them. */
export const withoutSizes = (events: readonly ActivityEvent[]): ActivityEvent[] => events.map(event => (
  event.kind === 'result' || event.kind === 'output' ? { ...event, outputChars: null } : event));

/** The JSON value of a line, or null for a line that is not a JSON object. */
export function parseLine(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
