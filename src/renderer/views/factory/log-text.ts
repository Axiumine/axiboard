// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log a running stage writes, as a person reads it: which file to follow, and its last lines (the raw
// stream-json of a Claude run turned into its text and the tools it called).
import type { FactoryStage } from '../../../common/factory/types';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The stages that write a log, and how far along the pipeline each is. */
const RANK: Partial<Record<FactoryStage, number>> = { intake: 0, spec: 1, build: 2, gate: 2, review: 3, approve: 4, merging: 4 };

const FIXED_LOGS: readonly (readonly [string, number])[] = [['intake.log', 0], ['spec.log', 1], ['build.log', 2], ['approve.log', 4]];

/**
 * The log to follow for a job in `stage`: the newest of intake.log, spec.log, build.log, the reviews of this
 * round and approve.log among `names`, never one of a stage the job has not reached. Null when there is none.
 */
export function liveLogName(names: readonly string[], stage: FactoryStage, round: number): string | null {
  const limit = RANK[stage];
  if (limit === undefined) return null;
  const reviews = names.filter(name => name.startsWith(`round-${round}/review-`) && name.endsWith('.log')).sort((a, b) => a.localeCompare(b));
  const ordered = [...FIXED_LOGS.slice(0, 3), ...reviews.map(name => [name, 3] as const), ...FIXED_LOGS.slice(3)];
  const found = ordered.filter(([name, rank]) => rank <= limit && names.includes(name));
  return found.at(-1)?.[0] ?? null;
}

function parse(line: string): Json | null {
  try {
    const value: unknown = JSON.parse(line);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const clip = (text: string, size: number): string => (text.length > size ? `${text.slice(0, size)}…` : text);

/** What a tool was called with, on one line. */
function briefOf(input: unknown): string {
  return input === undefined ? '' : JSON.stringify(input);
}

function blockLines(block: unknown): string[] {
  if (!isObject(block)) return [];
  if (block.type === 'text' && typeof block.text === 'string') return block.text.split('\n');
  if (block.type === 'tool_use') return [clip(`> ${String(block.name)} ${briefOf(block.input)}`.trimEnd(), 200)];
  return [];
}

/** One line of the raw log: the text of an assistant message, a tool call or the result; other events say nothing. */
function readable(line: string): string[] {
  const event = parse(line);
  if (event === null) return [clip(line, 400)];
  const content = isObject(event.message) ? event.message.content : undefined;
  if (event.type === 'assistant' && Array.isArray(content)) return content.flatMap(blockLines);
  if (event.type === 'result' && typeof event.result === 'string') return [`Result: ${clip(event.result, 400)}`];
  return [];
}

/** The raw lines that are read: a log of an hour is large, and only its end is shown. */
const RAW_LINES = 600;

/** The last `count` readable lines of a log. */
export function logTail(text: string, count = 200): string[] {
  const raw = text.split('\n').filter(line => line.trim() !== '').slice(-RAW_LINES);
  return raw.flatMap(readable).slice(-count);
}
