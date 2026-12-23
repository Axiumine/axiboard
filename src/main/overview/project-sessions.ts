// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project, for the sources of its Overview: which ones they are, which project one is in, by the rule
// of the project's own list (activity/ownership.ts), and what one is called. A session that has just started has no row
// yet, and one that ended is no longer live: both are looked at.
import { createOwnership } from '../activity/ownership';
import type { DbModule } from '../main-types';
import { sessionTitle } from '../session-title';

export interface LiveSession {
  realSessionId?: string | null;
  projectId?: string | null;
  projectPath?: string | null;
  _cliTitle?: string | null;
  exited?: boolean;
  isPlainTerminal?: boolean;
}

/** A session that runs now, of whatever project, and the folder it runs in. */
export interface RunningSession { id: string; title: string; folder: string }

export interface ProjectSessionsDeps {
  db: Pick<DbModule, 'getProject' | 'listProjects' | 'getMeta' | 'getAllMeta' | 'getAllCached' | 'getCachedSessionInfo'>;
  /** The live ones, by the id they were launched with. */
  live: ReadonlyMap<string, LiveSession>;
}

export interface ProjectSessions {
  idsOf: (projectId: string) => Set<string>;
  /** Null for a session in no project, undefined for an id no session has. */
  ownerOf: (sessionId: string) => string | null | undefined;
  /** Its title on one line, '' when it has none. */
  titleOf: (sessionId: string) => string;
  running: () => RunningSession[];
}

/** The live session with this id, the one it was launched with or the one it has now. */
export function liveSessionIn<S extends Pick<LiveSession, 'realSessionId'>>(live: ReadonlyMap<string, S>, sessionId: string): S | undefined {
  return live.get(sessionId) ?? [...live.values()].find(session => session.realSessionId === sessionId);
}

export function createProjectSessions({ db, live }: ProjectSessionsDeps): ProjectSessions {
  const liveOne = (sessionId: string): LiveSession | undefined => liveSessionIn(live, sessionId);

  /** The project it is filed in and the folder it runs in; null for an id no session has. */
  function placeOf(sessionId: string): { filed: string | null | undefined; folder: string | null | undefined } | null {
    const session = liveOne(sessionId);
    const row = db.getCachedSessionInfo(sessionId);
    const meta = db.getMeta(sessionId);
    if (!session && !row && !meta) return null;
    return { filed: meta?.projectId ?? session?.projectId, folder: session?.projectPath ?? row?.projectPath };
  }

  function ownerOf(sessionId: string): string | null | undefined {
    const place = placeOf(sessionId);
    if (!place) return undefined;
    if (place.filed && db.getProject(place.filed)) return place.filed;
    const ownerOfFolder = createOwnership({ listProjects: () => db.listProjects(), getAllMeta: () => new Map() });
    return ownerOfFolder(sessionId, place.folder);
  }

  function idsOf(projectId: string): Set<string> {
    const owner = createOwnership(db);
    const listed = db.getAllCached();
    const ids = new Set(listed.filter(row => owner(row.sessionId, row.projectPath) === projectId).map(row => row.sessionId));
    for (const [key, session] of live) {
      const id = session.realSessionId ?? key;
      if (!ids.has(id) && ownerOf(id) === projectId) ids.add(id);
    }
    return ids;
  }

  const titleOf = (sessionId: string): string =>
    sessionTitle({ meta: db.getMeta(sessionId), row: db.getCachedSessionInfo(sessionId), live: liveOne(sessionId) });

  const running = (): RunningSession[] => [...live].flatMap(([key, { realSessionId, projectPath, exited, isPlainTerminal }]) => {
    if (exited || isPlainTerminal || !projectPath) return [];
    const id = realSessionId ?? key;
    return [{ id, title: titleOf(id), folder: projectPath }];
  });

  return { idsOf, ownerOf, titleOf, running };
}
