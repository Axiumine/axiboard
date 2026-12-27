// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log a running stage writes, as a person reads it: which file to follow, and its last lines (the raw
// stream-json of a Claude run turned into its text and the tools it called).
import type { FactoryStage } from './factory-types';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** The stages that write a log, and how far along the pipeline each is. */
const RANK: Partial<Record<FactoryStage, number>> = { intake: 0, spec: 1, build: 2, gate: 2, review: 3, approve: 4, merging: 4 };

const FIXED_LOGS: readonly (readonly [string, number])[] = [
  ['intake.log', 0],
  ['spec.log', 1],
  ['build.log', 2],
  ['approve.log', 4],
];

/**
 * The log to follow for a job in `stage`: the newest of intake.log, spec.log, build.log, the reviews of this
 * round and approve.log among `names`, never one of a stage the job has not reached. Null when there is none.
 */
function liveLogName(names: readonly string[], stage: FactoryStage, round: number): string | null {
  const limit = RANK[stage];
  if (limit === undefined) return null;
  const reviews = names.filter((name) => name.startsWith(`round-${round}/review-`) && name.endsWith('.log')).sort((a, b) => a.localeCompare(b));
  const ordered = [...FIXED_LOGS.slice(0, 3), ...reviews.map((name) => [name, 3] as const), ...FIXED_LOGS.slice(3)];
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

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** A Codex item: the message of the model, or the command it starts (the same command finishing says nothing more). */
function codexLines(event: Json): string[] {
  const { item } = event;
  if (!isObject(item)) return [];
  if (event.type === 'item.completed' && item.type === 'agent_message') return (text(item.text) ?? '').split('\n').filter((line) => line !== '');
  if (event.type === 'item.started' && item.type === 'command_execution') return [clip(`> Shell: ${text(item.command) ?? ''}`.trimEnd().replace(/:$/, ''), 200)];
  return [];
}

/** An OpenCode event: the text of a step, or a tool it calls. */
function opencodeLines(event: Json): string[] {
  const part = isObject(event.part) ? event.part : {};
  if (event.type === 'text') return (text(part.text) ?? '').split('\n').filter((line) => line !== '');
  const input = isObject(part.state) ? part.state.input : undefined;
  return [clip(`> ${String(part.tool)} ${briefOf(input)}`.trimEnd(), 200)];
}

/** The words of an error event of either CLI. */
function errorLine(event: Json): string[] {
  const inner = isObject(event.error) ? event.error : event;
  return [`Error: ${text(inner.message) ?? 'The run failed.'}`];
}

/** What each type of event says: Claude Code's stream, then Codex's and OpenCode's; a type that is not here says nothing. */
const SAYS = new Map<string, (event: Json) => string[]>([
  [
    'assistant',
    (event) => {
      const content = isObject(event.message) ? event.message.content : undefined;
      return isList(content) ? content.flatMap(blockLines) : [];
    },
  ],
  ['result', (event) => (typeof event.result === 'string' ? [`Result: ${clip(event.result, 400)}`] : [])],
  ['item.started', codexLines],
  ['item.completed', codexLines],
  ['text', opencodeLines],
  ['tool_use', opencodeLines],
  ['turn.failed', (event) => [`Error: ${text(isObject(event.error) ? event.error.message : undefined) ?? 'The turn failed.'}`]],
  ['error', errorLine],
]);

/** One line of the raw log, as the person reads it: the text of the model, the tools and commands it runs, the result and the errors. */
function readable(line: string): string[] {
  const event = parse(line);
  if (event === null) return [clip(line, 400)];
  return (typeof event.type === 'string' ? SAYS.get(event.type)?.(event) : undefined) ?? [];
}

/** The raw lines that are read: a log of an hour is large, and only its end is shown. */
const RAW_LINES = 600;

/** The last `count` readable lines of a log. */
function logTail(text: string, count = 200): string[] {
  const raw = text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-RAW_LINES);
  return raw.flatMap(readable).slice(-count);
}

/** How often the log of a running stage is read again. */
const LOG_POLL_MS = 3000;

/** The most characters of a log a phone reads each time: the end of it (the computer cuts from the next whole line). */
const LOG_TAIL_CHARS = 60_000;

/** What the live log says before it has lines, and while it has not been read. */
const LOG_EMPTY = 'No output yet.';
const LOG_WAITING = 'Waiting for output…';

/** The text of the live log box: the lines, "No output yet." for a log with none, "Waiting for output…" until the first read. */
const liveLogText = (text: string | null): string => (text === '' ? LOG_EMPTY : (text ?? LOG_WAITING));

/** What a screen says of the files of a job while it reads them, and when there is nothing to show. */
const FILE_NOTES = {
  loading: 'Loading…',
  missing: 'This file is not there.',
  empty: 'No files yet.',
  /** A file is cut at the computer when it is too long to send whole. */
  cut: '…(cut: the end of the file is on the computer)',
} as const;

/** What the computer answers to a read of a job's file: the names, and the text of the one asked for (null when it is not there). */
type FileAnswer = { names: string[]; text: string | null; truncated?: true } | { error: string };

/**
 * One read of the log of the job's stage: what to keep, `undefined` to leave what is kept (a read that cannot be made, or one
 * that came after the view went), or the empty text when there is no log file yet or none with a line (which the view tells
 * from a read that has not come back). `read` asks the computer for a file ('' for the names), `tail` for the end of it only.
 */
async function readLiveLog(read: (name: string, tail?: number) => Promise<FileAnswer>, job: { stage: FactoryStage; round: number }, isLive: () => boolean, tail?: number): Promise<string | undefined> {
  const listed = await read('');
  if (!isLive() || 'error' in listed) return undefined;
  const name = liveLogName(listed.names, job.stage, job.round);
  const file = name === null ? null : await read(name, tail);
  if (!isLive() || (file !== null && 'error' in file)) return undefined;
  return file === null || file.text === null ? '' : logTail(file.text).join('\n');
}

export { FILE_NOTES, LOG_EMPTY, LOG_POLL_MS, LOG_TAIL_CHARS, LOG_WAITING, liveLogName, liveLogText, logTail, readLiveLog };
export type { FileAnswer };
