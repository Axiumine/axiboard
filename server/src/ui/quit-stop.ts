// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Quit and Stop All Sessions…", the desktop app's way out for sessions that would otherwise go on in herdr-core
// (src/main/app/app-menu.ts). The sessions counted by the question are the ones stopped, under the id each has by then;
// with none running it is the plain quit.
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Link } from '../link/link';
import { attempt } from './attempt';
import type { Dialogs } from './contract';
import { lostText, stopAllText } from './quit-text';

/** How long the sessions are given to stop before the person is told. */
const STOP_WAIT_MS = 10_000;

interface QuitStopping {
  readonly link: Link;
  readonly dialogs: Dialogs;
  /** What is written and not saved (unsavedOf). */
  readonly lost: readonly string[];
  readonly quit: () => void;
  /** The plain quit, with its question. */
  readonly plain: () => unknown;
  readonly waitMs?: number | undefined;
}

async function runningIds(link: Link): Promise<string[]> {
  const active = await link.request('get-active-sessions');
  return isList(active) ? active.filter((id): id is string => typeof id === 'string') : [];
}

/** A counted session that gets its own id, or a new one by a fork, is stopped under the new one. */
function followIds(link: Link, ids: string[]): () => void {
  return link.onEvent(({ event, args }) => {
    if (event !== 'session-detected' && event !== 'session-forked') return;
    const [from, to] = args;
    const at = ids.findIndex((id) => id === from);
    if (at >= 0 && typeof to === 'string') ids[at] = to;
  });
}

/** Whether the session no longer runs. One that ended by itself meanwhile answers 'not running'. */
async function stopped(link: Link, sessionId: string): Promise<boolean> {
  try {
    const answer = await link.request('stop-session', sessionId);
    return !isRecord(answer) || answer['ok'] !== false || answer['error'] === 'not running';
  } catch {
    return false;
  }
}

/** Stops them all at once; answers how many did not say they stopped in time. */
async function stopEach(link: Link, ids: readonly string[], waitMs: number): Promise<number> {
  let done = 0;
  const all = Promise.all(
    ids.map(async (id) => {
      if (await stopped(link, id)) done += 1;
    }),
  );
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    all,
    new Promise((resolve) => {
      timer = setTimeout(resolve, waitMs);
    }),
  ]);
  clearTimeout(timer);
  return ids.length - done;
}

async function ask({ link, dialogs, lost }: QuitStopping, count: number): Promise<boolean> {
  const text = `${await stopAllText(link, count)}${lostText(lost)}`;
  return dialogs.confirm({ title: 'Quit and Stop All Sessions', text, yes: 'Stop All and Quit', danger: true });
}

export async function quitStoppingSessions(asked: QuitStopping): Promise<void> {
  const { link, dialogs, quit, plain, waitMs = STOP_WAIT_MS } = asked;
  let ids: string[] = [];
  const read = await attempt(dialogs, async () => {
    ids = await runningIds(link);
  });
  if (!read) return;
  if (!ids.length) {
    plain();
    return;
  }
  const unfollow = followIds(link, ids);
  const yes = await ask(asked, ids.length);
  unfollow();
  if (!yes) return;
  dialogs.notice('Stopping the sessions…');
  const left = await stopEach(link, ids, waitMs);
  const anyway = { title: 'Quit anyway?', text: `${left} of ${ids.length} did not stop and may go on running.`, yes: 'Quit', danger: true };
  if (left && !(await dialogs.confirm(anyway))) return;
  quit();
}
