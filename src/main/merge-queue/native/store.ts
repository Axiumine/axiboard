// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the queue of a repository keeps in its git folder, under axiboard-queue/: state.json, written whole through a
// rename and only under the state's lock, and events.jsonl, which loses its older half when it grows too big. A state
// that was cut all the same is set aside, so that the queue works again.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf, fieldsOf, isList } from '../../../common/unknown-values';
import { QueueError } from '../engine';
import type { ActiveBatch, QueueEntry, QueueEvent, SubmitRequest } from '../engine';
import { lock } from './lock';

export const FOLDER = 'axiboard-queue';
/** The files that change when something happens in the queue, from the git folder of the repository. */
export const WATCHED: readonly string[] = [`${FOLDER}/state.json`, `${FOLDER}/events.jsonl`];

const MAX_EVENT_BYTES = 512 * 1024;
/** How many entries that are over for good are remembered. */
export const MAX_OVER = 200;
const RENAME_TRIES = 20;

/** Why an entry was rejected, kept until it is taken up again. */
export interface StoredCard {
  gate: string | null;
  exitCode: number | null;
  summary: string;
  log: string;
  logPath: string | null;
  baseCommit: string | null;
  at: number;
}

export interface StoredEntry extends QueueEntry {
  priority: NonNullable<SubmitRequest['priority']>;
  /** How many times the failure has passed to another owner. */
  transfers: number;
  claim: { by: string; expiresAt: number } | null;
  card: StoredCard | null;
}

export interface State {
  version: 1;
  paused: boolean;
  batches: number;
  /** Batches in a row that rejected something: the next ones are smaller. */
  failures: number;
  entries: StoredEntry[];
  batch: ActiveBatch | null;
  /** What is being pushed, written before the push: a drain that dies then is read from origin. */
  pushing: { commit: string; entries: string[] } | null;
}

export type Emit = (event: Partial<QueueEvent> & Pick<QueueEvent, 'kind' | 'entryId'>) => void;

const empty = (): State => ({ version: 1, paused: false, batches: 0, failures: 0, entries: [], batch: null, pushing: null });

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return null;
    throw err;
  }
}

function isState(value: unknown): value is State {
  const { version, entries } = fieldsOf(value);
  return version === 1 && isList(entries);
}

function parseState(text: string): State {
  try {
    const value: unknown = JSON.parse(text);
    if (isState(value)) return value;
  } catch {
    // Said below.
  }
  throw new QueueError('failed', `The state of the merge queue cannot be read: ${FOLDER}/state.json.`);
}

export function readState(dir: string): State {
  const text = readText(path.join(dir, 'state.json'));
  return text === null ? empty() : parseState(text);
}

/** A rename over a file another program has open fails on Windows: it is tried again for a moment. */
function replace(from: string, to: string): void {
  let tries = 1;
  for (;;) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (tries >= RENAME_TRIES || !['EPERM', 'EACCES', 'EBUSY'].includes(String(codeOf(err)))) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      tries += 1;
    }
  }
}

function writeAtomic(file: string, content: string): void {
  const temporary = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  // On the disk before the rename: after a power cut the file is the old one or the new one, never an empty one.
  const open = fs.openSync(temporary, 'w');
  try {
    fs.writeFileSync(open, content);
    fs.fsyncSync(open);
  } finally {
    fs.closeSync(open);
  }
  replace(temporary, file);
}

function appendEvents(dir: string, events: QueueEvent[]): void {
  if (!events.length) return;
  const file = path.join(dir, 'events.jsonl');
  const added = events.map((event) => `${JSON.stringify(event)}\n`).join('');
  const before = readText(file) ?? '';
  if (before.length + added.length <= MAX_EVENT_BYTES) {
    fs.appendFileSync(file, added);
    return;
  }
  const kept = before.slice(before.indexOf('\n', before.length - MAX_EVENT_BYTES / 2) + 1);
  writeAtomic(file, kept + added);
}

/** Not whole JSON. A state of another shape, such as a newer version's, is not this: it stays where it is. */
function isCut(file: string): boolean {
  const text = readText(file);
  if (text === null) return false;
  try {
    JSON.parse(text);
    return false;
  } catch {
    return true;
  }
}

/** A cut state is renamed and the queue starts again empty, which the events say: no operation could read it. */
export async function setAsideCut(dir: string): Promise<void> {
  const file = path.join(dir, 'state.json');
  if (!isCut(file)) return;
  const held = await lock(path.join(dir, 'locks', 'state'));
  try {
    // Another may have done it while the lock was waited for.
    if (!isCut(file)) return;
    const aside = `state.unreadable-${Date.now()}.json`;
    replace(file, path.join(dir, aside));
    const detail = `The state of the merge queue could not be read and was set aside as ${FOLDER}/${aside}. ` + 'The queue starts again empty: submit the waiting commits again.';
    appendEvents(dir, [{ at: Date.now(), kind: 'other', entryId: null, batch: null, commit: null, durationSeconds: null, detail }]);
  } finally {
    held.release();
  }
}

const isOver = ({ state, reason }: StoredEntry): boolean => state === 'landed' || (state === 'rejected' && reason === 'abandoned');

/**
 * A cancelled or replaced entry is forgotten, as the other engine does, and of the landed and abandoned ones the newest
 * are kept; one that an entry in flight still waits for stays, as an unknown one counts as landed.
 */
function prune(state: State): void {
  const waited = new Set(state.entries.filter((entry) => entry.state === 'queued' || entry.state === 'verifying').flatMap((entry) => entry.after));
  const cancelled = state.entries.filter((entry) => entry.reason === 'cancelled');
  const over = state.entries.filter(isOver).sort((a, b) => Number(a.finishedAt) - Number(b.finishedAt));
  const gone = new Set([...cancelled, ...over.slice(0, -MAX_OVER)].filter((entry) => !waited.has(entry.id)));
  if (gone.size) state.entries = state.entries.filter((entry) => !gone.has(entry));
}

/** Changes the state under its lock: written only when it is not what it was, then its events. */
export async function updateState<T>(dir: string, change: (state: State, emit: Emit) => T): Promise<T> {
  const held = await lock(path.join(dir, 'locks', 'state'));
  try {
    const state = readState(dir);
    const before = JSON.stringify(state);
    const events: QueueEvent[] = [];
    const result = change(state, (event) => events.push({ at: Date.now(), batch: null, commit: null, durationSeconds: null, detail: null, ...event }));
    prune(state);
    const after = JSON.stringify(state);
    if (after !== before) writeAtomic(path.join(dir, 'state.json'), after);
    appendEvents(dir, events);
    return result;
  } finally {
    held.release();
  }
}

const isEvent = (value: unknown): value is QueueEvent => {
  const { kind, at } = fieldsOf(value);
  return typeof kind === 'string' && typeof at === 'number';
};

/** The events, oldest first; a line that is cut or not an event is left out. */
export function readEvents(dir: string): QueueEvent[] {
  const events: QueueEvent[] = [];
  for (const line of (readText(path.join(dir, 'events.jsonl')) ?? '').split('\n')) {
    try {
      const value: unknown = JSON.parse(line);
      if (isEvent(value)) events.push(value);
    } catch {
      // Empty, or cut.
    }
  }
  return events;
}
