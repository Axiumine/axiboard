// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads a session's transcript on the transcript worker (workers/read-conversation.ts)
// and gives the main thread only the part it asked for: a transcript reaches
// hundreds of megabytes, and reading one on the main thread freezes every window
// and terminal. One worker serves all the reads, side by side. A worker that
// fails, or does not answer in time, fails the reads that wait for it, and the
// next read starts a new one. Reads of one session asked several times at once
// are one read.

import { Worker } from 'node:worker_threads';
import type { PendingCall } from '../../shared/src/permission-call';
import type { ContextUsage } from '../../shared/src/remote/dto';
import { messageOf } from '../common/unknown-values';
import type { ActionText } from './activity/read-action';
import { worker } from './app-paths';
import type { QuestionRead } from './open-question-read';
import type { ConversationEnd, Place, RecentEntries, SinceRead, TranscriptRow } from './transcript-ops';
import type { ConversationPart } from './transcript-reader';

/** How long one read may take: a transcript of hundreds of megabytes takes seconds, never this long. */
const READ_TIMEOUT_MS = 60 * 1000;
/** How long the worker is kept with nothing to read: it holds the memory of the last large read. */
const IDLE_MS = 30 * 1000;
/** Messages asked for beyond those wanted: the oldest of a window may be cut, and the answer must not depend on it. */
const LAST_MESSAGES_MARGIN = 4;

interface Waiting {
  resolve(value: unknown): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

/** What the worker answers to the read with this id: its result, or why it failed (the error's message, and its code when it has one). */
interface Answer {
  id: number;
  result?: unknown;
  error?: string;
  code?: string;
}

interface TranscriptReadsOptions {
  timeoutMs?: number;
  idleMs?: number;
}

/** The size of an answer, for the reads whose caller gives one. */
const sized = (maxBytes: number | undefined): { maxBytes?: number } => (maxBytes === undefined ? {} : { maxBytes });

/** The reads of a session's transcript, each on the transcript worker. `maxBytes` is the most the entries of an answer hold, when it is to be less than the reader's own limit. */
class TranscriptReads {
  readonly #timeoutMs: number;
  readonly #idleMs: number;
  #worker: Worker | null = null;
  #lastId = 0;
  #idleTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #waiting = new Map<number, Waiting>();
  /** The reads that run now, by what they ask: each kind has its own, so that what one gives is known. */
  readonly #shared = {
    entries: new Map<string, Promise<unknown[]>>(),
    since: new Map<string, Promise<SinceRead>>(),
    tail: new Map<string, Promise<ConversationPart & { cursor: number }>>(),
    end: new Map<string, Promise<ConversationEnd | (ConversationPart & { cursor: number })>>(),
    place: new Map<string, Promise<Place>>(),
    before: new Map<string, Promise<ConversationPart>>(),
    lastAssistant: new Map<string, Promise<{ text: string; truncated: boolean }>>(),
    recent: new Map<string, Promise<RecentEntries>>(),
    action: new Map<string, Promise<ActionText>>(),
    contextUsage: new Map<string, Promise<ContextUsage | null>>(),
    openQuestion: new Map<string, Promise<QuestionRead>>(),
    pendingCalls: new Map<string, Promise<PendingCall[]>>(),
  };

  constructor({ timeoutMs = READ_TIMEOUT_MS, idleMs = IDLE_MS }: TranscriptReadsOptions = {}) {
    this.#timeoutMs = timeoutMs;
    this.#idleMs = idleMs;
  }

  /** Every viewer entry of the session. */
  entries(row: TranscriptRow): Promise<unknown[]> {
    return this.#read(this.#shared.entries, 'entries', row);
  }

  /** The entries written after `cursor`, or the end of the conversation when they are too many for an answer, and the cursor for the next read. */
  since(row: TranscriptRow, cursor: number, maxBytes?: number): Promise<SinceRead> {
    return this.#read(this.#shared.since, 'since', row, { cursor, ...sized(maxBytes) });
  }

  /** The last `count` entries of the conversation, where they start, how many messages come before them, and the cursor. */
  tail(row: TranscriptRow, count: number, maxBytes?: number): Promise<ConversationPart & { cursor: number }> {
    return this.#read(this.#shared.tail, 'tail', row, { count, ...sized(maxBytes) });
  }

  /** The last `count` entries of the conversation and the cursor, read from the end of the file: where they start comes from `place`, unless it is said. */
  end(row: TranscriptRow, count: number): Promise<ConversationEnd | (ConversationPart & { cursor: number })> {
    return this.#read(this.#shared.end, 'end', row, { count });
  }

  /** Where the `shown` entries that end at `cursor` start in the conversation; `messages` of them are messages. */
  place(row: TranscriptRow, shown: { cursor: number; shown: number; messages: number }): Promise<Place> {
    return this.#read(this.#shared.place, 'place', row, shown);
  }

  /** The `count` messages before the place `before`, with the tool calls between them. */
  before(row: TranscriptRow, before: number, count: number, maxBytes?: number): Promise<ConversationPart> {
    return this.#read(this.#shared.before, 'before', row, { before, count, ...sized(maxBytes) });
  }

  /** The last thing the agent said. */
  lastAssistant(row: TranscriptRow): Promise<{ text: string; truncated: boolean }> {
    return this.#read(this.#shared.lastAssistant, 'lastAssistant', row);
  }

  /** The entries at the end of the transcript, from the first of at least `messages` messages on. */
  recent(row: TranscriptRow, messages: number): Promise<RecentEntries> {
    return this.#read(this.#shared.recent, 'recent', row, { messages });
  }

  /** What one tool call was given and what it answered: `path` is the transcript it is in, a subagent's or the session's. */
  action(row: TranscriptRow, action: { path: string; callId: string }): Promise<ActionText> {
    return this.#read(this.#shared.action, 'action', row, { action });
  }

  /** How many tokens the context holds now; null when the transcript does not say. */
  contextUsage(row: TranscriptRow): Promise<ContextUsage | null> {
    return this.#read(this.#shared.contextUsage, 'contextUsage', row);
  }

  /** The question the agent waits on, asked since `since`; a file still at `stamp` is not read again. */
  openQuestion(row: TranscriptRow, since: number, stamp: string): Promise<QuestionRead> {
    return this.#read(this.#shared.openQuestion, 'openQuestion', row, { since, stamp });
  }

  /** The tool calls of the turn in progress that have no result yet. */
  pendingCalls(row: TranscriptRow): Promise<PendingCall[]> {
    return this.#read(this.#shared.pendingCalls, 'pendingCalls', row);
  }

  /**
   * The last `count` messages of a conversation as `fold` makes them of the entries (session-control's lastMessages).
   * More of the end of the transcript is asked for until the messages that were asked for, and a few more that may be
   * cut at its start, are there: the answer is then what the whole transcript gives.
   */
  async lastMessages<T>(row: TranscriptRow, count: number, fold: (entries: unknown[], count: number) => T[]): Promise<T[]> {
    const wanted = count + LAST_MESSAGES_MARGIN;
    for (let messages = wanted; ; messages *= 4) {
      const { entries, complete } = await this.recent(row, messages);
      const found = fold(entries, wanted);
      if (complete || found.length >= wanted) return count > 0 ? found.slice(-count) : [];
    }
  }

  /** Ends the worker; reads that wait for it fail. */
  close(): void {
    if (this.#worker) this.#retire(this.#worker, new Error('The transcript reader was closed'));
  }

  /** One read; asked again while it runs, it is the same read. */
  #read<T>(shared: Map<string, Promise<T>>, op: string, { runtime, sessionId, folder, sessionFile }: TranscriptRow, params: object = {}): Promise<T> {
    // Only what the worker needs of the row goes to it: a cached row also holds the whole text of the session.
    const row = { runtime, sessionId, folder, sessionFile };
    const key = JSON.stringify([op, row, params]);
    const running = shared.get(key);
    if (running) return running;
    const started = this.#send<T>({ op, row, ...params }).finally(() => shared.delete(key));
    shared.set(key, started);
    return started;
  }

  #send<T>(request: object): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = ++this.#lastId;
      const target = this.#current();
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error('Reading the transcript took too long'));
        this.#retire(target, new Error('The transcript reader was stopped'));
      }, this.#timeoutMs);
      timer.unref();
      this.#waiting.set(id, { resolve, reject, timer });
      // A read that waits keeps the program running; a worker with nothing to do does not (#rest).
      target.ref();
      this.#rest();
      try {
        target.postMessage({ id, ...request });
      } catch (err) {
        clearTimeout(timer);
        this.#waiting.delete(id);
        reject(new Error(messageOf(err)));
      }
    });
  }

  /** The worker, started when there is none. */
  #current(): Worker {
    if (this.#worker) return this.#worker;
    const created = new Worker(worker('read-conversation'));
    created.on('message', (message: Answer) => {
      if (this.#worker === created) this.#answer(message);
    });
    created.on('error', (err: Error) => this.#retire(created, err));
    created.on('exit', (code: number) => this.#retire(created, new Error(`The transcript reader stopped (${code})`)));
    this.#worker = created;
    return created;
  }

  #answer({ id, result, error, code }: Answer): void {
    const wait = this.#waiting.get(id);
    if (!wait) return; // it was given up on
    this.#waiting.delete(id);
    clearTimeout(wait.timer);
    if (error === undefined) wait.resolve(result);
    else wait.reject(Object.assign(new Error(error), code === undefined ? {} : { code }));
    this.#rest();
  }

  /** Ends the worker: what waits for it fails with `reason`, and the next read starts a new one. */
  #retire(ended: Worker, reason: Error): void {
    if (this.#worker !== ended) return;
    this.#worker = null;
    void ended.terminate();
    for (const wait of this.#waiting.values()) {
      clearTimeout(wait.timer);
      wait.reject(reason);
    }
    this.#waiting.clear();
    this.#rest();
  }

  /** With nothing left to read the worker is let go after a while; with something, it is kept. */
  #rest(): void {
    if (this.#idleTimer) clearTimeout(this.#idleTimer);
    this.#idleTimer = null;
    const idle = this.#worker;
    if (this.#waiting.size || !idle) return;
    idle.unref();
    this.#idleTimer = setTimeout(() => this.#retire(idle, new Error('The transcript reader was let go')), this.#idleMs);
    this.#idleTimer.unref();
  }
}

const createTranscriptReads = (options?: TranscriptReadsOptions): TranscriptReads => new TranscriptReads(options);

export { createTranscriptReads };
export type { TranscriptReads };
