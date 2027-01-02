// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a CLI says that it runs in the background: a command left running, a call it moved there. Kept as a note on the
// session, and no more: a server left on for days and a test that ends in a minute look the same, so it does not say
// that the session waits. Its turn is over, and it is finished (session-awaiting.ts has what it does wait for).
//
// Nothing tells it again after a restart of the app: until the CLI says something new of them, they are not known.

import type { SessionAwaiting, SessionBackground } from '../../shared/src/remote/dto';
import { maskTokens } from './activity/redact';
import type { TaskReport } from './cli-state';

/** Any program in the terminal can write these records. */
const MOST_TASKS = 50;
const MOST_NAMED = 5;
const LONGEST_NAME = 80;

export interface BackgroundSession {
  _tasks?: Map<string, { since: number; title: string | undefined }>;
  _background?: SessionBackground;
  _awaiting?: SessionAwaiting;
}

const nameOf = (title: string | undefined): string | undefined => title && maskTokens(title).replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME);

/** Notes that a task runs, or has ended. Whether that changed what there is to say. */
export function noteTask(session: BackgroundSession, { id, isRunning, title }: TaskReport): boolean {
  const tasks = (session._tasks ??= new Map());
  if (isRunning ? tasks.has(id) || tasks.size >= MOST_TASKS : !tasks.delete(id)) return false;
  if (isRunning) tasks.set(id, { since: Date.now(), title: nameOf(title) });
  const all = [...tasks.values()];
  const titles = all.flatMap((task) => task.title ?? []).slice(0, MOST_NAMED);
  if (all.length) session._background = { count: all.length, since: Math.min(...all.map(({ since }) => since)), ...(titles.length && { titles }) };
  else delete session._background;
  return true;
}
