// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A started session's place in its caller's squad, for start_session: a new
// one (session-starts.ts) and one that goes on from another (resume-session.ts).

import type { SessionMeta } from '../session-control-types';

export const LEAD = 'lead';
// Where a message goes besides a name: every other session of the squad, the
// user, the session that started the sender. No session may be called so.
export const ALL = 'all';
export const OWNER = 'owner';
export const PARENT = 'parent';
// "queue" sends the merge queue's outcomes (merge-queue/outcomes.ts).
const RESERVED_NAMES = [LEAD, ALL, OWNER, PARENT, 'queue'];

/** Who started a session and where it is in the squad. */
export interface LaunchLink {
  launchedBy: string;
  squadId: string;
  squadName: string;
}

export interface SquadLinkDeps {
  db: {
    getMeta(id: string): SessionMeta | null | undefined;
    setSessionLaunch(id: string, link: { launchedBy: string | null; squadId: string; squadName: string }): unknown;
    squadMembers(squadId: string): { squadName: string }[];
  };
  refuse: (message: string) => never;
}

/** A start that went well: the session, its link, and what the caller was before it. */
export interface Joined {
  sessionId: string;
  link: LaunchLink;
  /** The caller's id when the link was made: it may have another one now. */
  callerWas: string;
  hadSquad: boolean;
}

export function createSquadLinks({ db, refuse }: SquadLinkDeps) {
  /** The new session's name in its squad. `squadId` is null before there is one. */
  function chooseName(wanted: string | undefined, cli: string, squadId: string | null): string {
    const members = squadId ? db.squadMembers(squadId) : [];
    const taken = new Set([...RESERVED_NAMES, ...members.map((member) => member.squadName)]);
    if (wanted !== undefined) {
      if (taken.has(wanted)) refuse(`The name "${wanted}" is already used in this squad.`);
      return wanted;
    }
    let number = 1;
    while (taken.has(`${cli}-${number}`)) number += 1;
    return `${cli}-${number}`;
  }

  /** Keeps the link true to the caller's id, and makes the caller the lead of a squad it did not have. */
  function join(callerId: string, { sessionId, link, callerWas, hadSquad }: Joined): void {
    if (link.launchedBy === callerWas && callerId !== callerWas) db.setSessionLaunch(sessionId, { ...link, launchedBy: callerId });
    if (hadSquad) return;
    // This writes all three values. Who launched the caller may have a new id too.
    const launchedBy = db.getMeta(callerId)?.launchedBy || null;
    db.setSessionLaunch(callerId, { launchedBy, squadId: link.squadId, squadName: LEAD });
  }

  return { chooseName, join };
}
