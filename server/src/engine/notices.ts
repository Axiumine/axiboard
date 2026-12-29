// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unread and needs-you marks. In the desktop app its page keeps them (src/renderer/app/shell/activity.ts) and tells
// main.ts, which tells the phones; a server has no page, so they are kept here, by the same rules. "Seen" is what a
// client has on its screen: the terminal interface or a phone, both through 'set-viewing'.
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
  log: { warn: (...data: unknown[]) => void };
}

/** As many as the desktop app keeps. */
const MOST = 200;

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

const textIds = (value: unknown): string[] => (isList(value) ? value.filter((id) => typeof id === 'string') : []);

interface Kept {
  ready?: unknown;
  attention?: unknown;
}

const isKept = (value: unknown): value is Kept => typeof value === 'object' && value !== null;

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
      if (!this.seen.has(id)) this.ready.add(id);
    }
  }

  notice(id: string, kind: unknown): void {
    if (kind === 'answered') this.attention.delete(id);
    else if (kind === 'attention' && !this.seen.has(id)) this.attention.add(id);
    else if (kind === 'idle') {
      this.setBusy(id, false);
      if (!this.seen.has(id)) this.ready.add(id);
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
  }

  snapshot(): Notices {
    return { ready: [...this.ready].slice(-MOST), attention: [...this.attention].slice(-MOST) };
  }
}

function heard(marks: Marks, channel: string, args: unknown[]): boolean {
  const [first, second, third] = args;
  if (channel === 'remote-viewing') marks.viewing(textIds(first));
  else if (typeof first !== 'string') return false;
  else if (channel === 'cli-busy-state') marks.setBusy(first, second === true);
  else if (channel === 'terminal-notification') marks.notice(first, third);
  else if (channel === 'remote-mark-read' && second === true) marks.markRead(first);
  else if (channel === 'remote-mark-read') marks.markUnread(first);
  else if (channel === 'session-detected' || channel === 'session-forked') marks.rekey(first, String(second));
  else return false;
  return true;
}

export function keepNotices({ addSink, publish, file, log }: NoticesDeps): void {
  const marks = new Marks(saved(file));
  let written = JSON.stringify(marks.snapshot());
  publish(marks.snapshot());
  addSink((channel, args) => {
    if (!heard(marks, channel, args)) return;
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
  });
}
