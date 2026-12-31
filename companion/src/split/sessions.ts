// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a split reads of the computer's sessions: which panes are gone, and which sessions can be added.
import { isLive } from '@/sessions/search-stop';
import type { Folder, LiveState, Session } from '@/sessions/model';

export const sessionsIn = (folders: readonly Folder[] | undefined): Map<string, Session> => new Map((folders ?? []).flatMap((folder) => folder.sessions).map((session) => [session.sessionId, session]));

/** The panes to drop: a session the computer no longer has, and a plain terminal that ended (it gives its space away). */
export function goneSessions(ids: readonly string[], sessions: ReadonlyMap<string, Session>, live: Readonly<Record<string, LiveState>>): Set<string> {
  return new Set(
    ids.filter((id) => {
      const session = sessions.get(id);
      if (!session) return !live[id];
      return session.type === 'terminal' && !isLive(live[id]);
    }),
  );
}

/** The open sessions that "Add to split" offers: those of the same project (or folder), not in the split yet. */
export function addable(target: Session, inSplit: readonly string[], sessions: ReadonlyMap<string, Session>, live: Readonly<Record<string, LiveState>>): Session[] {
  const same = (session: Session) => (target.projectId ? session.projectId === target.projectId : session.projectPath === target.projectPath);
  return [...sessions.values()].filter((session) => !inSplit.includes(session.sessionId) && session.sessionId !== target.sessionId && isLive(live[session.sessionId]) && same(session));
}
