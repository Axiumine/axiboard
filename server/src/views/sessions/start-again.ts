// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting a session, and going on with one. One started here that never saved a message has no conversation to resume:
// it is started again as it was started, as the desktop does with its row.
//
//   const sessionId = await resumeSession(link, preferences, { sessionId });  // throws the engine's words
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { dropDead } from '../../ui/dead-sessions';
import { preference, type Preferences } from '../../ui/preferences';
import { isRecord } from '../../ui/record';
import { starting } from '../session-overview/holding';

type Spec = Readonly<Record<string, unknown>>;

const FAILED = 'Could not start the session';
/** The newest ones: a session with a transcript resumes, and needs none. */
const MOST = 50;

const isStart = (entry: [string, unknown]): entry is [string, Spec] => isRecord(entry[1]);

const STARTS = preference<Readonly<Record<string, Spec>>>('starts.kept', {}, (stored) => (isRecord(stored) ? Object.fromEntries(Object.entries(stored).filter(isStart)) : undefined));

/** launch-session: the id of the session; the engine's words, or `failed`, when it does not start. */
export async function launch(link: Link, spec: object, failed: string): Promise<string> {
  const { sessionId, error } = fieldsOf(await link.request('launch-session', spec));
  if (typeof sessionId !== 'string') throw new Error(typeof error === 'string' && error ? error : failed);
  return sessionId;
}

/** Keeps what a new session was started with. */
export function rememberStart(preferences: Preferences | undefined, sessionId: string, spec: object): void {
  const asked = fieldsOf(spec);
  if (!preferences || asked['mode'] !== 'new') return;
  // Its line of the plan was written by this start: another one does not write it again.
  const again = Object.fromEntries(Object.entries(asked).filter(([key]) => key !== 'planItem'));
  const others = Object.entries(preferences.get(STARTS)).filter(([id]) => id !== sessionId);
  preferences.set(STARTS, Object.fromEntries([...others, [sessionId, again] as const].slice(-MOST)));
}

/** What a session started here was started with, while it may have saved nothing. */
export const keptStart = (preferences: Preferences, sessionId: string): Spec | undefined => preferences.get(STARTS)[sessionId];

/** Whether the computer has a conversation of it. Where that cannot be told, it has. */
export async function isSaved(link: Link, sessionId: string): Promise<boolean> {
  const folders = await link.request('get-projects', true).catch(() => null);
  return folders === null || folders.some(({ sessions }) => sessions.some((session) => session.sessionId === sessionId));
}

function forgetStart(preferences: Preferences, sessionId: string): void {
  preferences.set(STARTS, Object.fromEntries(Object.entries(preferences.get(STARTS)).filter(([id]) => id !== sessionId)));
}

interface Resumed {
  readonly sessionId: string;
  /** Those of "Resume with options". */
  readonly options?: object | undefined;
}

async function goOn(link: Link, preferences: Preferences | undefined, { sessionId, options }: Resumed): Promise<string> {
  const chosen = options ? { options } : {};
  try {
    return await launch(link, { mode: 'resume', sessionId, ...chosen }, FAILED);
  } catch (error) {
    const kept = preferences?.get(STARTS)[sessionId];
    // One of a CLI the user added is not started again: this would open a plain shell under its name.
    if (!preferences || !kept || 'otherCli' in kept || (await isSaved(link, sessionId))) throw error;
    // What was picked now goes over what it was started with, which keeps its agent, worktree and account.
    const again = options ? { ...kept, options: { ...fieldsOf(kept['options']), ...options } } : kept;
    const started = await launch(link, again, FAILED);
    // The new one takes its place: the old id has nothing left to start.
    forgetStart(preferences, sessionId);
    dropDead(link, sessionId);
    rememberStart(preferences, started, again);
    return started;
  }
}

/** Those on their way: a second press must not start a second session. */
const onTheWay = new Map<string, Promise<string>>();

/** Resumes it, or starts again one that never saved a message. Answers the id of the session that runs. */
export function resumeSession(link: Link, preferences: Preferences | undefined, asked: Resumed): Promise<string> {
  const { sessionId } = asked;
  const running = onTheWay.get(sessionId);
  if (running) return running;
  const started = starting(link, () => goOn(link, preferences, asked)).finally(() => onTheWay.delete(sessionId));
  onTheWay.set(sessionId, started);
  return started;
}
