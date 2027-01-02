// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project, for the sources of its Overview: which ones they are, which project one is in, by the rule
// of the project's own list (activity/ownership.ts), and what one is called. A session that has just started has no row
// yet, and one that ended is no longer live: both are looked at. A live one has two ids, the one it was launched with and
// the one its CLI gave it: it is always told by the second, once there is one.
import type { OtherCli } from '../../../shared/src/other-cli';
import type { SessionAwaiting } from '../../../shared/src/remote/dto';
import { createOwnership, type OwnerOf } from '../activity/ownership';
import type { DbModule } from '../main-types';
import { sessionTitle } from '../session-title';

export interface LiveSession {
  realSessionId?: string | null;
  projectId?: string | null;
  trackId?: string | null;
  projectPath?: string | null;
  runtime?: string | null;
  _cliTitle?: string | null;
  exited?: boolean;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  _openedAt?: number | null;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  /** What it waits for, its turn over (session-awaiting.ts). */
  _awaiting?: SessionAwaiting;
  /** Since when it works (session-quiet.ts). */
  _workingSince?: number;
}

/** A session of the project that has a terminal. */
export interface OpenTerminal {
  id: string;
  session: LiveSession;
}

/** A session that runs now, of whatever project, and the folder it runs in. */
export interface RunningSession {
  id: string;
  title: string;
  folder: string;
}

export interface ProjectSessionsDeps {
  db: Pick<DbModule, 'getProject' | 'listProjects' | 'getMeta' | 'getAllMeta' | 'getAllCached' | 'getCachedSessionInfo'>;
  /** The live ones, by the id they were launched with. */
  live: ReadonlyMap<string, LiveSession>;
}

export interface ProjectSessions {
  idsOf: (projectId: string) => Set<string>;
  /** Null for a session in no project, undefined for an id no session has. It may look up the folders of all the projects: `isSession` does not. */
  ownerOf: (sessionId: string) => string | null | undefined;
  /** Whether a session has this id, one in no list any more too, as long as something is kept of it. */
  isSession: (sessionId: string) => boolean;
  /** Those of these ids that are of sessions of the project. */
  among: (projectId: string, sessionIds: Iterable<string, unknown, unknown>) => Set<string>;
  /** The sessions of the project that have a terminal, each once. */
  openIn: (projectId: string) => OpenTerminal[];
  /** The id the session has now. */
  idNow: (sessionId: string) => string;
  /** Whether it is still there: listed, or running. */
  isKnown: (sessionId: string) => boolean;
  /** Its title on one line, '' when it has none. */
  titleOf: (sessionId: string) => string;
  running: () => RunningSession[];
}

/** The live session with this id, the one it was launched with or the one it has now. */
export function liveSessionIn<S extends Pick<LiveSession, 'realSessionId'>>(live: ReadonlyMap<string, S>, sessionId: string): S | undefined {
  return live.get(sessionId) ?? [...live.values()].find((session) => session.realSessionId === sessionId);
}

/** The project a session is filed in and the folder it runs in; null for an id no session has. */
function placeOf({ db, live }: ProjectSessionsDeps, sessionId: string): { filed: string | null | undefined; folder: string | null | undefined } | null {
  const session = liveSessionIn(live, sessionId);
  const row = db.getCachedSessionInfo(sessionId);
  const meta = db.getMeta(sessionId);
  if (!session && !row && !meta) return null;
  return { filed: meta?.projectId ?? session?.projectId, folder: session?.projectPath ?? row?.projectPath };
}

/** The projects of several sessions. The folders are looked up once, and only for a session that is filed in no project. */
function owners(deps: ProjectSessionsDeps): ProjectSessions['ownerOf'] {
  const { db } = deps;
  let ownerOfFolder: OwnerOf | null = null;
  return (sessionId) => {
    const place = placeOf(deps, sessionId);
    if (!place) return undefined;
    if (place.filed && db.getProject(place.filed)) return place.filed;
    if (!place.folder) return null;
    ownerOfFolder ??= createOwnership({ listProjects: () => db.listProjects(), getAllMeta: () => new Map() });
    return ownerOfFolder(sessionId, place.folder);
  };
}

export function createProjectSessions({ db, live }: ProjectSessionsDeps): ProjectSessions {
  const ownerOf = (sessionId: string): string | null | undefined => owners({ db, live })(sessionId);
  const isSession = (sessionId: string): boolean => placeOf({ db, live }, sessionId) !== null;

  function among(projectId: string, sessionIds: Iterable<string, unknown, unknown>): Set<string> {
    const owner = owners({ db, live });
    return new Set([...sessionIds].filter((id) => owner(id) === projectId));
  }

  function openIn(projectId: string): OpenTerminal[] {
    // While its id changes a session can be there under both.
    const byId = new Map([...live].map(([key, session]) => [session.realSessionId ?? key, session]));
    const own = among(projectId, byId.keys());
    return [...byId].filter(([id]) => own.has(id)).map(([id, session]) => ({ id, session }));
  }

  const idNow = (sessionId: string): string => live.get(sessionId)?.realSessionId ?? sessionId;

  function idsOf(projectId: string): Set<string> {
    const owner = createOwnership(db);
    const listed = db.getAllCached();
    const ids = new Set(listed.filter((row) => owner(row.sessionId, row.projectPath) === projectId).map((row) => row.sessionId));
    for (const { id } of openIn(projectId)) ids.add(id);
    return ids;
  }

  const isKnown = (sessionId: string): boolean => liveSessionIn(live, sessionId) !== undefined || db.getCachedSessionInfo(sessionId) !== null;

  const titleOf = (sessionId: string): string => sessionTitle({ meta: db.getMeta(sessionId), row: db.getCachedSessionInfo(sessionId), live: liveSessionIn(live, sessionId) });

  const running = (): RunningSession[] =>
    [...live].flatMap(([key, { realSessionId, projectPath, exited, isPlainTerminal }]) => {
      if (exited || isPlainTerminal || !projectPath) return [];
      const id = realSessionId ?? key;
      return [{ id, title: titleOf(id), folder: projectPath }];
    });

  return { idsOf, ownerOf, isSession, among, openIn, idNow, isKnown, titleOf, running };
}
