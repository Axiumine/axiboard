// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unread and needs-you marks. In the desktop app its page keeps them (src/renderer/app/shell/activity.ts) and tells
// main.ts, which tells the phones; a server has no page, so they are kept here, by the same rules. "Seen" is what a
// client has on its screen: the terminal interface or a phone, both through 'set-viewing'. A turn that ends while the
// session awaits something (src/main/session-awaiting.ts) is no end: its answer is unread once it awaits nothing more.
// One rule is the server's own: a question ends with its process, as a restart of the computer ends them all, so the
// mark of what waits for you goes with it. An answer that was not read stays.
import { isList, isRecord } from '@axiboard/shared/is-record';
import fs from 'node:fs';
import type { AddSink } from './desktop.cjs';

interface Notices {
  ready: string[];
  attention: string[];
}

export interface NoticesDeps {
  addSink: AddSink;
  /** What main.ts takes from the window: the phones and the alerts hear of the marks through it. */
  publish: (notices: Notices) => void;
  /** Where the marks are kept, so that they outlive the program. */
  file: string;
  /** The engine's sessions, once those kept running across a restart are picked up (get-session-states). */
  states: () => Promise<unknown>;
  log: { warn: (...data: unknown[]) => void };
}

/** As many as the desktop app keeps. */
const MOST = 200;

const textIds = (value: unknown): string[] => (isList(value) ? value.filter((id) => typeof id === 'string') : []);

interface Kept {
  ready?: unknown;
  attention?: unknown;
}

const isKept = (value: unknown): value is Kept => typeof value === 'object' && value !== null;

const isAwaited = (value: unknown): value is { answering?: unknown } => typeof value === 'object' && value !== null;

/** What was kept at the last quit; nothing when there is no file, or it cannot be read. */
function saved(file: string): Kept {
  try {
    const found: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isKept(found) ? found : {};
  } catch {
    return {};
  }
}

class Marks {
  readonly ready: Set<string>;
  readonly attention: Set<string>;
  private readonly busy = new Set<string>();
  /** The sessions that await something: whether each answers what the user wrote meanwhile. */
  private readonly awaiting = new Map<string, boolean>();
  private seen = new Set<string>();

  constructor(from: Kept) {
    this.ready = new Set(textIds(from.ready));
    this.attention = new Set(textIds(from.attention));
  }

  /** A new turn clears the answer that was not read; a turn that ends unseen leaves one. */
  setBusy(id: string, busy: boolean): void {
    const was = this.busy.has(id);
    if (busy === was) return;
    if (busy) {
      this.busy.add(id);
      this.ready.delete(id);
    } else {
      this.busy.delete(id);
      this.endTurn(id);
    }
  }

  /** Unread, unless someone looks at it or it goes on by itself: the end of an answer to the user is told all the same. */
  private endTurn(id: string): void {
    if (!this.seen.has(id) && this.awaiting.get(id) !== false) this.ready.add(id);
  }

  /** One that awaits nothing more and has not gone back to work has finished only now. */
  awaits(id: string, awaiting: unknown): void {
    const hasEnded = this.awaiting.has(id) && !awaiting && !this.busy.has(id);
    if (isAwaited(awaiting)) this.awaiting.set(id, awaiting.answering === true);
    else this.awaiting.delete(id);
    if (hasEnded && !this.seen.has(id)) this.ready.add(id);
  }

  /** Its process is over, and what it asked and awaited with it: that is no turn that ended. */
  exited(id: string): void {
    this.awaiting.delete(id);
    this.attention.delete(id);
  }

  notice(id: string, kind: unknown): void {
    if (kind === 'answered') this.attention.delete(id);
    else if (kind === 'attention' && !this.seen.has(id)) this.attention.add(id);
    else if (kind === 'idle') {
      this.setBusy(id, false);
      this.endTurn(id);
    }
  }

  /** Opening a session clears its marks. */
  viewing(ids: string[]): void {
    for (const id of ids) {
      if (this.seen.has(id)) continue;
      this.ready.delete(id);
      this.attention.delete(id);
    }
    this.seen = new Set(ids);
  }

  markRead(id: string): void {
    this.ready.delete(id);
  }

  markUnread(id: string): void {
    this.ready.add(id);
  }

  /** Codex starts under an id of its own, which changes once its transcript is there. */
  rekey(from: string, to: string): void {
    if (from === to) return;
    for (const set of [this.ready, this.attention, this.busy]) if (set.delete(from)) set.add(to);
    const answering = this.awaiting.get(from);
    if (answering === undefined) return;
    this.awaiting.delete(from);
    this.awaiting.set(to, answering);
  }

  snapshot(): Notices {
    return { ready: [...this.ready].slice(-MOST), attention: [...this.attention].slice(-MOST) };
  }
}

type Hear = (marks: Marks, id: string, args: unknown[]) => void;

const rekeyed: Hear = (marks, id, [, to]) => marks.rekey(id, String(to));

/** What the engine's events say of a session, by their channel. */
const HEARD: ReadonlyMap<string, Hear> = new Map<string, Hear>([
  ['cli-busy-state', (marks, id, [, busy]) => marks.setBusy(id, busy === true)],
  ['terminal-notification', (marks, id, [, , kind]) => marks.notice(id, kind)],
  ['remote-mark-read', (marks, id, [, read]) => (read === true ? marks.markRead(id) : marks.markUnread(id))],
  ['session-detected', rekeyed],
  ['session-forked', rekeyed],
  ['session-awaiting', (marks, id, [, awaiting]) => marks.awaits(id, awaiting)],
  ['process-exited', (marks, id) => marks.exited(id)],
]);

function heard(marks: Marks, channel: string, args: unknown[]): boolean {
  const [first] = args;
  if (channel === 'remote-viewing') {
    marks.viewing(textIds(first));
    return true;
  }
  const hear = HEARD.get(channel);
  if (!hear || typeof first !== 'string') return false;
  hear(marks, first, args);
  return true;
}

/** The ids of the sessions whose process runs, of what get-session-states answers; null when it says none of that. */
function runningIn(states: unknown): ReadonlySet<string> | null {
  if (!isList(states)) return null;
  return new Set(states.flatMap((state) => (isRecord(state) && state['exited'] !== true ? textIds([state['sessionId']]) : [])));
}

/** Of the needs-you marks kept from before, those of what runs no more go. */
async function dropEnded(marks: Marks, states: NoticesDeps['states'], tell: () => void): Promise<void> {
  const kept = [...marks.attention];
  if (!kept.length) return;
  const running = runningIn(await states());
  if (!running) return;
  for (const id of kept) if (!running.has(id)) marks.attention.delete(id);
  tell();
}

export function keepNotices({ addSink, publish, states, file, log }: NoticesDeps): void {
  const marks = new Marks(saved(file));
  let written = JSON.stringify(marks.snapshot());
  /** Saves the marks and says them, when they are not those said last. */
  const tell = (): void => {
    const notices = marks.snapshot();
    const text = JSON.stringify(notices);
    if (text === written) return;
    written = text;
    try {
      fs.writeFileSync(file, text);
    } catch (err) {
      log.warn('[notices] could not be saved', err);
    }
    publish(notices);
  };
  publish(marks.snapshot());
  addSink((channel, args) => {
    if (heard(marks, channel, args)) tell();
  });
  dropEnded(marks, states, tell).catch((err: unknown) => log.warn('[notices] the running sessions could not be read', err));
}
