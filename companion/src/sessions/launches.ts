// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { originWords } from '@axiboard/shared/session-origin';
import { cleanDisplayName, sessionTitle, type Folder, type Session } from './model';

// Sessions that other sessions started (the desktop's session-launches.js):
// who started a session, as a chip on its row and a link in its header. A
// session whose launcher is not listed counts as started by none, unless an app
// outside Axiboard started it (`launchedFrom`).

/** Every session of every folder, by its id. */
export function launchIndex(folders: readonly Folder[]): Map<string, Session> {
  const byId = new Map<string, Session>();
  for (const folder of folders) for (const session of folder.sessions) byId.set(session.sessionId, session);
  return byId;
}

/** The session that started this one, or null. */
export function launcherOf(session: Session, byId: ReadonlyMap<string, Session>): Session | null {
  const id = session.launchedBy;
  return (id && id !== session.sessionId && byId.get(id)) || null;
}

/** "↳ {who started it}", then the session's name in the squad; null without a starter. */
const startedChip = (starter: string | null | undefined, { squadName }: Session): string | null => (starter ? `↳ ${starter}` + (squadName ? ` · ${squadName}` : '') : null);

/** A row's chip: who started the session, and its name in the squad; null for a session nobody listed started. */
export function launchLabel(session: Session, byId: ReadonlyMap<string, Session>): string | null {
  const launcher = launcherOf(session, byId);
  return startedChip(launcher ? sessionTitle(launcher) : session.launchedFrom, session);
}

const TITLE_MAX = 40;
const cut = (title: string): string => (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title);

/** A session's title cut to fit a chip or a group's name. */
const shortTitle = (session: Session): string => cut(cleanDisplayName(session.name || session.aiTitle || session.summary || session.firstPrompt) || 'New session');

const children = new WeakMap<ReadonlyMap<string, Session>, Map<string, number>>();

/** How many listed sessions each one started, counted once per index. */
function childCount(session: Session, byId: ReadonlyMap<string, Session>): number {
  let counts = children.get(byId);
  if (!counts) {
    counts = new Map();
    for (const child of byId.values()) {
      const parent = launcherOf(child, byId);
      if (parent) counts.set(parent.sessionId, (counts.get(parent.sessionId) ?? 0) + 1);
    }
    children.set(byId, counts);
  }
  return counts.get(session.sessionId) ?? 0;
}

/**
 * The Sessions list's chip: who started a session and its name in the squad,
 * or how many it started when nobody started it, or where the user started it
 * from, when not at the computer; null otherwise.
 */
export function launchChip(session: Session, byId: ReadonlyMap<string, Session>): string | null {
  const launcher = launcherOf(session, byId);
  const started = startedChip(launcher ? shortTitle(launcher) : cut(session.launchedFrom ?? ''), session);
  if (started) return started;
  const count = childCount(session, byId);
  if (count) return `⇢ ${count}`;
  const origin = originWords(session.origin);
  return origin && `↳ ${origin.name}`;
}

/** The group of the sessions the user started from the phone, or by voice. */
function originGroup(origin: Session['origin']): { key: string; label: string } | null {
  const words = originWords(origin);
  return words && { key: `user:${words.name}`, label: `Started ${words.how}` };
}

/**
 * The group of a session under "Launched by": a launcher that nobody started is
 * with the sessions it started; those of a launcher that is itself in another
 * group have one of their own, and so have those of an app outside Axiboard, and
 * those the user started from the phone or by voice; the others are together, last.
 */
export function launchGroupOf(session: Session, byId: ReadonlyMap<string, Session>): { key: string; label: string; last?: boolean } {
  if (session.launchedFrom) return { key: String(session.launchedBy), label: `Started from ${session.launchedFrom}` };
  const head = launcherOf(session, byId) || (childCount(session, byId) ? session : null);
  if (!head) return originGroup(session.origin) ?? { key: 'none', label: 'Not started by a session', last: true };
  const title = shortTitle(head);
  return { key: head.sessionId, label: launcherOf(head, byId) ? `Started by ${title}` : `${title} and the sessions it started` };
}
