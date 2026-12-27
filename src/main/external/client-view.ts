// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What of Axiboard one app outside it sees: the projects the user chose for it
// and their sessions. Any other answers as one that does not exist. A session
// or a folder is in the project the app shows it in, found among all of them:
// one of a project that is not for this app never turns up in another.

import type { ExternalClient } from '../../common/external-apps';
import type { ControlDeps } from '../main-types';
import type { ManageSources } from '../manage/manage-types';
import type { ScopeRules } from '../manage/read-scope';
import type { SessionControl } from '../session-control';
import { refuse } from '../session-control-messages';
import { SessionReads, holderOf, projectNamed, type Caller, type SessionReadsDeps } from '../session-control-read';
import type { Project, ProjectSessionRow, SessionRow } from '../session-control-types';
import { clientIdOf } from './client-id';

/** What the core of the sessions' tools is made from, and what it shares (session-control.ts). */
export interface ExternalSources {
  host: ControlDeps & { app: ManageSources };
  core: SessionControl['shared'];
}

const NO_SESSION = 'There is no session with this id.';

/** Without what a session was told, which the app shows for one that has no name. */
const givenTitle = (row: SessionRow): string => row.name || row.aiTitle || 'Untitled';

/** The reads of the sessions' tools, where a folder is first looked for among every project. */
class ClientReads extends SessionReads {
  private readonly holding: (folder: string) => Project | null;

  constructor(deps: SessionReadsDeps, holding: (folder: string) => Project | null) {
    super(deps);
    this.holding = holding;
  }

  override projectHolding(folder: string): Project | null {
    return this.holding(folder);
  }
}

export interface ClientView {
  client: ExternalClient;
  /** The app as the tools know who calls. */
  caller: Caller;
  /** Those of the app, with only the client's projects in them. */
  projects: ControlDeps['projects'];
  scope: ScopeRules;
  reads: SessionReads;
  /** The project it names, or the call ends. */
  project(given: string): Project;
}

/** What it may see of the sessions: the titles in its projects, and what was said there only if the user chose so. */
function scopeOf({ readsContent }: ExternalClient, sees: (projectId: string | null | undefined) => boolean, projectOf: (id: string) => Project | null | undefined): ScopeRules {
  const mayName = (_callerId: string, id: string): boolean => sees(projectOf(id)?.id);
  const mayRead = (callerId: string, id: string): boolean => readsContent && mayName(callerId, id);
  return {
    level: () => 'project',
    mayName,
    mayRead,
    idToRead: (callerId, _givenId, id) => (mayRead(callerId, id) ? id : null),
    mayReadProject: (_callerId, projectId) => readsContent && sees(projectId),
    mayLookInto: (_callerId, projectId) => sees(projectId),
    refusal: () => NO_SESSION,
  };
}

/**
 * Whether it may know a folder. A session of a project it sees may run in one of
 * a project it does not see: of the projects that hold a folder, also one inside
 * another, the nearest says it.
 */
function folderRule(projects: ControlDeps['projects'], sees: (projectId: string) => boolean): (folder: string) => boolean {
  let known: { own: string; isSeen: boolean }[] | null = null;
  return (folder) => {
    known ??= projects.listProjects().flatMap(({ id, root }) => [root, ...projects.listProjectFolders(id).map(({ path }) => path)].map((own) => ({ own, isSeen: sees(id) })));
    const holding = known.filter(({ own }) => projects.isInside(folder, own));
    const nearest = Math.max(...holding.map(({ own }) => own.length));
    return holding.length === 0 || holding.some(({ own, isSeen }) => isSeen && own.length === nearest);
  };
}

export function viewFor({ host, core }: ExternalSources, client: ExternalClient): ClientView {
  const { projects } = host;
  const { live, placeOf, projectByFolder } = core;
  const chosen = new Set(client.projectIds);
  const sees = (projectId: string | null | undefined): boolean => !!projectId && (client.everyProject || chosen.has(projectId));
  const ifSeen = <P extends { id: string }>(project: P | null | undefined): P | null => (project && sees(project.id) ? project : null);
  const ownerOf = (row: ProjectSessionRow): string | undefined => {
    const all = projects.listProjects();
    return (all.find(({ id }) => id === row.projectId) ?? projectByFolder(all, row.projectPath))?.id;
  };
  const own: ControlDeps['projects'] = {
    ...projects,
    listProjects: () => projects.listProjects().filter(({ id }) => sees(id)),
    listProjectSessions: (id, archived) => projects.listProjectSessions(id, archived).filter((row) => ownerOf(row) === id),
  };
  const projectOf = (id: string, folder: string | null | undefined): Project | null => ifSeen(placeOf(id, folder).project);
  const scope = scopeOf(client, sees, (id) => reads.projectOfSession(id));
  const callerId = clientIdOf(client.id);
  const reads: SessionReads = new ClientReads(
    {
      db: host.db,
      squads: host.squads,
      liveState: host.liveState,
      liveStates: host.liveStates,
      readTail: host.readTail,
      unread: () => host.app.unread(),
      projects: own,
      projectOf,
      scope,
      refuse,
      currentId: live.currentId,
      stateOf: live.stateOf,
      mayNameFolder: folderRule(projects, sees),
      mayNameLauncher: (id) => id === callerId || scope.mayName(callerId, id),
      projectByFolder: (_rows, folder) => ifSeen(projectByFolder(projects.listProjects(), folder)),
      ...(client.readsContent ? {} : { titleOf: givenTitle }),
    },
    (folder) => ifSeen(holderOf(projects, folder)),
  );
  return {
    client,
    caller: { id: callerId },
    projects: own,
    scope,
    reads,
    project: (given) => projectNamed(own.listProjects(), given) ?? refuse(`No project named "${given}".`),
  };
}
