// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that died on its own before it saved a message: the computer's lists drop it as it ends. Its row is kept
// until the program ends, as the desktop keeps it with its terminal; one started again, or archived, goes.
import type { Folder, Session } from '@axiboard/shared/session-rows';
import type { Link } from '../link/link';
import { createStore, useStore, type Store } from './store';

/** The most rows kept: the one that ended longest ago goes. */
export const MOST_DEAD = 20;

/** `failed`: the CLI the user added that it ran ended with an error, so its command may be wrong. */
type Kept = Session & { readonly failed?: boolean };

type Dead = ReadonlyMap<string, Kept>;

const engines = new WeakMap<Link, Store<Dead>>();

export function deadOf(link: Link): Store<Dead> {
  const known = engines.get(link);
  if (known) return known;
  const made = createStore<Dead>(new Map());
  engines.set(link, made);
  return made;
}

export function keepDead(link: Link, session: Kept): void {
  deadOf(link).set((was) => {
    const others = [...was].filter(([id]) => id !== session.sessionId);
    return new Map([...others, [session.sessionId, session] as const].slice(-MOST_DEAD));
  });
}

/** What the user changed of one, as its name or its pin: no read of the lists brings it. */
export function changeDead(link: Link, sessionId: string, part: Partial<Session>): void {
  deadOf(link).set((was) => {
    const kept = was.get(sessionId);
    return kept ? new Map(was).set(sessionId, { ...kept, ...part }) : was;
  });
}

export function dropDead(link: Link, sessionId: string): void {
  deadOf(link).set((was) => (was.has(sessionId) ? new Map([...was].filter(([id]) => id !== sessionId)) : was));
}

export const isDead = (link: Link, sessionId: string): boolean => deadOf(link).get().has(sessionId);

/** The folders as read, with the dead ones the computer no longer lists, each in its folder. */
export function withDead(folders: readonly Folder[], dead: Dead): readonly Folder[] {
  const listed = new Set(folders.flatMap((folder) => folder.sessions.map((session) => session.sessionId)));
  const missing = [...dead.values()].filter((session) => !listed.has(session.sessionId));
  if (!missing.length) return folders;
  const paths = new Set(folders.map((folder) => folder.projectPath));
  const alone = [...new Set(missing.map((session) => session.projectPath))].filter((path) => !paths.has(path));
  const all = [...folders, ...alone.map((path): Folder => ({ folder: path, projectPath: path, sessions: [] }))];
  return all.map((folder) => {
    const back = missing.filter((session) => session.projectPath === folder.projectPath);
    return back.length ? { ...folder, sessions: [...folder.sessions, ...back] } : folder;
  });
}

export const useDead = (link: Link): Dead => useStore(deadOf(link));
