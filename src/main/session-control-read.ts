// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools that only look (session-control.ts has the others, and says
// who may call): the projects, the sessions of a squad or of a project, and
// what was said in one.

import type { CachedSession, ControlLiveState, Project, ProjectFolder, ProjectSessionRow, SessionMeta, SessionRow, Track } from './session-control-types';
import type { SquadStore } from './squad-store';

/** A message of a conversation, as the tools give it. */
export interface Message {
  role: string;
  text: string;
}

/** The session that calls, under the id it has now (session-control-live.ts). */
interface Caller { id: string }

interface SessionReadsDeps {
  db: {
    getMeta(id: string): SessionMeta | null | undefined;
    readonly getCachedSessionInfo: (id: string) => CachedSession | null | undefined;
    squadMembers(squadId: string): { sessionId: string; squadName: string }[];
  };
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listTracks(projectId: string): Track[];
    resolveScheduleContext(spec: { projectId: string; trackId: string | null }): { target: { projectPath: string } };
    listProjectSessions(projectId: string): ProjectSessionRow[];
  };
  squads: Pick<SquadStore, 'claims' | 'statusOf'>;
  liveState: (id: string) => ControlLiveState | null | undefined;
  liveStates: () => ControlLiveState[];
  /** A session's state in one word (session-control-live.ts). */
  stateOf: (id: string) => string;
  readTail: (id: string, n: number) => Promise<{ messages?: Message[]; error?: string }>;
  /** The project a session that runs, or ran, in a folder is in. */
  projectOf: (id: string, folder: string | null | undefined) => Project | null | undefined;
  projectByFolder: (rows: Project[], folder: string | null | undefined) => Project | null;
  /** A session's current id, if the caller may read it; else the call ends. */
  readableId: (caller: Caller, id: string) => string;
  /** Ends the call with a sentence for the agent. */
  refuse: (message: string) => never;
}

const DEFAULT_CLI = 'claude';
const MAX_PROJECT_SESSIONS = 50;

// Projects have no other closed state: one that is done is an archived one.
export const isOpenProject = (project: Project): boolean => project.status !== 'done';

/** The title a session's row has in the app. */
const titleOf = (row: SessionRow): string | null => row.name || row.aiTitle || row.summary || row.firstPrompt || null;

/** What was saved of a session by name: null for what was not. */
const savedFields = ({ name = null, squadName = null, launchedBy = null }: SessionMeta) => ({ name, squadName, launchedBy });
const titleFields = ({ aiTitle = null, summary = null, firstPrompt = null }: CachedSession) => ({ aiTitle, summary, firstPrompt });

const modifiedAt = (row: ProjectSessionRow): number => new Date(row.modified || 0).getTime();

export class SessionReads {
  private readonly deps: SessionReadsDeps;

  constructor(deps: SessionReadsDeps) {
    this.deps = deps;
  }

  listProjects() {
    const { projects } = this.deps;
    return projects.listProjects().filter(isOpenProject).map((project) => {
      const startFolder = (trackId: string | null): string => projects.resolveScheduleContext({ projectId: project.id, trackId }).target.projectPath;
      return {
        id: project.id,
        name: project.name,
        root: project.root,
        defaultFolder: startFolder(null),
        folders: projects.listProjectFolders(project.id).map(({ path, mode }) => ({ path, mode })),
        tracks: projects.listTracks(project.id).map(({ id, name }) => ({ id, name, folder: startFolder(id) })),
      };
    });
  }

  /** A session's row for list_sessions. */
  private listed(row: SessionRow, project: Project | null | undefined) {
    const { id: projectId = null, name: projectName = null } = project ?? {};
    return {
      sessionId: row.sessionId,
      name: row.squadName || null,
      title: titleOf(row),
      cli: row.runtime || null,
      projectId,
      projectName,
      folder: row.projectPath || null,
      launchedBy: row.launchedBy || null,
      state: this.deps.stateOf(row.sessionId),
    };
  }

  /** What is known about a session, open or ended, as a row of the app has it. */
  rowOf(sessionId: string) {
    const { db, liveState } = this.deps;
    const cached: CachedSession = db.getCachedSessionInfo(sessionId) ?? {};
    const { runtime, projectPath = null } = liveState(sessionId) ?? cached;
    return {
      sessionId, ...savedFields(db.getMeta(sessionId) ?? {}), ...titleFields(cached), projectPath,
      // A row from before the CLI was recorded is Claude's.
      runtime: runtime || (projectPath ? DEFAULT_CLI : null),
    };
  }

  /** The project a session is in now. */
  projectOfSession(id: string): Project | null | undefined {
    return this.deps.projectOf(id, this.rowOf(id).projectPath);
  }

  listSessions(caller: Caller, { scope }: { scope: string }) {
    if (scope === 'project') {
      const project = this.projectOfSession(caller.id);
      return project ? this.listProjectSessions(project) : [];
    }
    const { db, squads, projectOf } = this.deps;
    const squadId = db.getMeta(caller.id)?.squadId;
    const ids = squadId ? db.squadMembers(squadId).map(member => member.sessionId) : [caller.id];
    const held = squadId ? squads.claims(squadId) : [];
    // In the squad, what each one does and the files it holds (design 9).
    return ids.map(id => this.rowOf(id)).map(row => ({
      ...this.listed(row, projectOf(row.sessionId, row.projectPath)),
      status: squadId && row.squadName ? squads.statusOf(squadId, row.squadName) : null,
      claims: held.filter(claim => claim.by === row.squadName).map(({ path, until }) => ({ path, until })),
    }));
  }

  /**
   * The running ones first, then the most recent. Plain terminals are not
   * sessions of an agent. The app's rows follow links, so a root or a folder
   * replaced by one brings in sessions of other places. Each row is placed
   * again in the app's order, without following them: by the project it names,
   * if there is one, or else by its folder as it is written. This is not
   * projectOf, which takes what is saved before the live state: a session that
   * was moved before it had a transcript would be in no list.
   */
  private listProjectSessions(project: Project) {
    const { projects, liveStates, projectByFolder } = this.deps;
    const known = projects.listProjects();
    const ownerOf = (row: ProjectSessionRow): Project | null => known.find(({ id }) => id === row.projectId) || projectByFolder(known, row.projectPath);
    const running = new Set(liveStates().filter(session => !session.exited).map(session => session.sessionId));
    const isRunning = (row: ProjectSessionRow): number => Number(running.has(row.sessionId));
    return projects.listProjectSessions(project.id)
      .filter(row => !row.archived && row.type !== 'terminal' && ownerOf(row)?.id === project.id)
      .sort((a, b) => isRunning(b) - isRunning(a) || modifiedAt(b) - modifiedAt(a))
      .slice(0, MAX_PROJECT_SESSIONS)
      .map(row => this.listed(row, project));
  }

  async readSession(caller: Caller, { sessionId, last }: { sessionId: string; last: number }) {
    const { readTail, readableId, refuse } = this.deps;
    const { messages, error } = await readTail(readableId(caller, sessionId), last);
    if (error) refuse(error);
    return messages;
  }
}
