// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools that only look (session-control.ts has the others, and says
// who may call): the projects, the sessions of a squad or of a project, and
// what was said in one.

import { backgroundShort } from '../../shared/src/session-awaiting-text';
import { starterIdOf } from '../../shared/src/session-origin';
import type { CachedSession, ControlLiveState, Project, ProjectFolder, ProjectSessionRow, SessionMeta, SessionRow, Track } from './session-control-types';
import { awaitingNote } from './session-control-wait';
import { OWN_PROJECT_ONLY, type ScopeRules } from './manage/read-scope';
import type { SquadStore } from './squad-store';

/** A message of a conversation, as the tools give it. */
export interface Message {
  role: string;
  text: string;
}

/** The session that calls, under the id it has now (session-control-live.ts). */
export interface Caller {
  id: string;
}

interface ListOptions {
  scope: string;
  project?: string;
  archived?: boolean;
  offset?: number;
}

export interface SessionReadsDeps {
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
    isInside(folder: string, parent: string): boolean;
    /** With `archived`, the archived ones too. */
    listProjectSessions(projectId: string, archived?: boolean): ProjectSessionRow[];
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
  /** The id a session has now, whatever it had before. */
  currentId: (id: string) => string;
  scope: ScopeRules;
  /** The title a row is shown with; left out, the one it has in the app. */
  titleOf?: (row: SessionRow) => string | null;
  /** Whether the caller may know who started a session; left out, always. */
  mayNameLauncher?: (launcherId: string) => boolean;
  /** Whether the caller may know the folder a session runs in; left out, always. */
  mayNameFolder?: (folder: string) => boolean;
  /** The sessions that finished and the user has not looked at. */
  unread: () => string[];
  /** Ends the call with a sentence for the agent. */
  refuse: (message: string) => never;
}

const DEFAULT_CLI = 'claude';
/** How many sessions of a project one call lists. */
const PAGE = 50;

// Projects have no other closed state: one that is done is an archived one.
export const isOpenProject = (project: Project): boolean => project.status !== 'done';

/** The title a session's row has in the app. */
const titleInApp = (row: SessionRow): string | null => row.name || row.aiTitle || row.summary || row.firstPrompt || null;

/** What was saved of a session by name: null for what was not. */
const savedFields = ({ name = null, squadName = null, launchedBy = null }: SessionMeta) => ({ name, squadName, launchedBy });
const titleFields = ({ aiTitle = null, summary = null, firstPrompt = null }: CachedSession) => ({ aiTitle, summary, firstPrompt });
const markFields = ({ trackId = null, starred = null, archived = null }: SessionMeta) => ({ trackId, starred, archived });

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The project an agent named, by its id or by its name, or null. */
export const projectNamed = <P extends Project>(rows: P[], given: string): P | null => rows.find((row) => row.id === given) ?? rows.find((row) => sameName(row.name, given)) ?? null;
/** The first project whose root or attached folder has a folder. */
export const holderOf = ({ listProjects, listProjectFolders, isInside }: Pick<SessionReadsDeps['projects'], 'listProjects' | 'listProjectFolders' | 'isInside'>, folder: string): Project | null =>
  listProjects().find((project) => [project.root, ...listProjectFolders(project.id).map(({ path }) => path)].some((own) => isInside(folder, own))) ?? null;
/** Said only when it holds: most rows have none of it. */
const ifSo = <K extends string>(key: K, value: unknown): Partial<Record<K, true>> => {
  const said: Partial<Record<K, true>> = {};
  if (value) said[key] = true;
  return said;
};

const modifiedAt = (row: ProjectSessionRow): number => new Date(row.modified || 0).getTime();
const activity = ({ modified }: SessionRow): { modified?: string } => (modified ? { modified: new Date(modified).toISOString() } : {});

export class SessionReads {
  private readonly deps: SessionReadsDeps;

  constructor(deps: SessionReadsDeps) {
    this.deps = deps;
  }

  listProjects({ archived }: { archived?: boolean }) {
    const { projects } = this.deps;
    return projects
      .listProjects()
      .filter((project) => archived || isOpenProject(project))
      .map((project) => {
        const startFolder = (trackId: string | null): string => projects.resolveScheduleContext({ projectId: project.id, trackId }).target.projectPath;
        return {
          id: project.id,
          name: project.name,
          root: project.root,
          defaultFolder: startFolder(null),
          folders: projects.listProjectFolders(project.id).map(({ path, mode }) => ({ path, mode })),
          tracks: projects.listTracks(project.id).map(({ id, name, status }) => ({ id, name, folder: startFolder(id), ...ifSo('done', status === 'done') })),
          ...ifSo('done', !isOpenProject(project)),
        };
      });
  }

  /** A session's row for list_sessions, with what is worth saying of it for `callerId`. */
  private listed(row: SessionRow, project: Project | null | undefined, callerId: string) {
    const { id: projectId = null, name: projectName = null } = project ?? {};
    const { titleOf = titleInApp } = this.deps;
    return {
      sessionId: row.sessionId,
      name: row.squadName || null,
      title: titleOf(row),
      cli: row.runtime || null,
      projectId,
      projectName,
      folder: this.folderOf(row),
      launchedBy: this.launcherOf(row),
      state: this.deps.stateOf(row.sessionId),
      ...this.marks(row, project, callerId),
    };
  }

  private folderOf({ projectPath }: SessionRow): string | null {
    const { mayNameFolder = () => true } = this.deps;
    return projectPath && mayNameFolder(projectPath) ? projectPath : null;
  }

  private launcherOf({ launchedBy }: SessionRow): string | null {
    const { mayNameLauncher = () => true } = this.deps;
    const id = starterIdOf(launchedBy);
    return id !== null && mayNameLauncher(id) ? id : null;
  }

  private marks(row: SessionRow, project: Project | null | undefined, callerId: string) {
    const isAwaiting = this.deps.stateOf(row.sessionId) === 'awaiting';
    const track = project && row.trackId ? this.deps.projects.listTracks(project.id).find(({ id }) => id === row.trackId) : null;
    return {
      ...(track ? { track: track.name } : {}),
      ...ifSo('you', row.sessionId === callerId),
      ...this.goesOn(row, isAwaiting),
      ...ifSo('unread', !isAwaiting && this.deps.unread().includes(row.sessionId)),
      ...ifSo('starred', row.starred),
      ...ifSo('archived', row.archived),
    };
  }

  /** What a session whose turn is over waits for, or what its CLI still runs, which says nothing of whether it has finished. */
  private goesOn({ sessionId }: SessionRow, isAwaiting: boolean) {
    const { awaiting, background, busy } = this.deps.liveState(sessionId) ?? {};
    if (isAwaiting && awaiting) return { awaiting: awaitingNote(awaiting) };
    return background && !busy ? { background: backgroundShort(background, Date.now()) } : {};
  }

  /** A session by its id, as list_sessions has it, with when it was last active. */
  describe(id: string, callerId: string) {
    const row = this.rowOf(id);
    return { ...this.listed(row, this.deps.projectOf(id, row.projectPath), callerId), ...activity(row) };
  }

  /** What is known about a session, open or ended, as a row of the app has it. */
  rowOf(sessionId: string) {
    const { db, liveState } = this.deps;
    const meta: SessionMeta = db.getMeta(sessionId) ?? {};
    const cached: CachedSession = db.getCachedSessionInfo(sessionId) ?? {};
    const { runtime, projectPath = null } = liveState(sessionId) ?? cached;
    return {
      sessionId,
      ...savedFields(meta),
      ...markFields(meta),
      ...titleFields(cached),
      projectPath,
      modified: cached.modified ?? null,
      // A row from before the CLI was recorded is Claude's.
      runtime: runtime || (projectPath ? DEFAULT_CLI : null),
    };
  }

  /** The project a session is in now. */
  projectOfSession(id: string): Project | null | undefined {
    return this.deps.projectOf(id, this.rowOf(id).projectPath);
  }

  /** The project whose root or attached folder has a folder. */
  projectHolding(folder: string): Project | null {
    return holderOf(this.deps.projects, folder);
  }

  /** The project an agent asks about: its own unless it names one, which it may look into only as the user decided. */
  projectToRead(caller: Caller, given: string | undefined): Project | null | undefined {
    if (given === undefined) return this.projectOfSession(caller.id);
    const { projects, refuse, scope } = this.deps;
    const project = projectNamed(projects.listProjects(), given) ?? refuse(`No project named "${given}".`);
    return scope.mayLookInto(caller.id, project.id) ? project : refuse(OWN_PROJECT_ONLY);
  }

  listSessions(caller: Caller, { scope, project: given, archived, offset = 0 }: ListOptions) {
    if (scope === 'project' || given !== undefined) {
      const project = this.projectToRead(caller, given);
      return project
        ? this.projectRows(project, archived)
            .slice(offset, offset + PAGE)
            .map((row) => ({ ...this.listed(row, project, caller.id), ...activity(row) }))
        : [];
    }
    return this.listSquad(caller);
  }

  private listSquad(caller: Caller) {
    const { db, squads, projectOf } = this.deps;
    const squadId = db.getMeta(caller.id)?.squadId;
    const ids = squadId ? db.squadMembers(squadId).map((member) => member.sessionId) : [caller.id];
    const held = squadId ? squads.claims(squadId) : [];
    // In the squad, what each one does and the files it holds (design 9).
    return ids
      .map((id) => this.rowOf(id))
      .map((row) => ({
        ...this.listed(row, projectOf(row.sessionId, row.projectPath), caller.id),
        status: squadId && row.squadName ? squads.statusOf(squadId, row.squadName) : null,
        claims: held.filter((claim) => claim.by === row.squadName).map(({ path, until }) => ({ path, until })),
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
  projectRows(project: Project, archived = false): ProjectSessionRow[] {
    const { projects, liveStates, projectByFolder } = this.deps;
    const known = projects.listProjects();
    const ownerOf = (row: ProjectSessionRow): Project | null => known.find(({ id }) => id === row.projectId) || projectByFolder(known, row.projectPath);
    const running = new Set(
      liveStates()
        .filter((session) => !session.exited)
        .map((session) => session.sessionId),
    );
    const isRunning = (row: ProjectSessionRow): number => Number(running.has(row.sessionId));
    return projects
      .listProjectSessions(project.id, archived)
      .filter((row) => (archived || !row.archived) && row.type !== 'terminal' && ownerOf(row)?.id === project.id)
      .sort((a, b) => isRunning(b) - isRunning(a) || modifiedAt(b) - modifiedAt(a));
  }

  /** The id to read of a session, its current one unless the caller was given an earlier one; else the call ends. */
  readableId(caller: Caller, givenId: string): string {
    const { currentId, refuse, scope } = this.deps;
    return scope.idToRead(caller.id, givenId, currentId(givenId)) ?? refuse(scope.refusal(caller.id));
  }

  async readSession(caller: Caller, { sessionId, last, skip = 0 }: { sessionId: string; last: number; skip?: number }) {
    const { readTail, refuse } = this.deps;
    const { messages = [], error } = await readTail(this.readableId(caller, sessionId), last + skip);
    if (error) refuse(error);
    return skip ? messages.slice(0, -skip).slice(-last) : messages;
  }
}
