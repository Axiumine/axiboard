// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview (overview/), put together from what main.ts has: its layouts, and the hub that reads the sources
// of its widgets through the app's own handlers. It also follows the app's events, to keep when each session finished or
// asked something. A paired phone asks for the same (remote-overview.ts); what it holds of a deleted project goes with
// the rest (overview/forget.ts).
import { fieldsOf, present } from '../../common/unknown-values';
import { connectForgeAnswers } from '../forge-answers';
import { ensureRepoWatch as watchGit } from '../git-graph-service';
import { ensureRepoWatch as watchHg } from '../hg-graph-watch';
import { getHandler } from '../ipc-registry';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { clientName } from '../external/client-id';
import type { DbModule } from '../main-types';
import { holdWrite } from '../maintenance/held-writes';
import { listPendingDiffs } from '../mcp-bridge';
import { createGitHubLimit, gitHubHostOf, gitHubResetOf } from '../overview/github-limit';
import { createSourceHub, type SourceHub } from '../overview/hub';
import { registerOverview } from '../overview/ipc';
import { OverviewLayouts } from '../overview/layouts';
import { createMarksRecorder, type MarkedSession } from '../overview/marks-recorder';
import { createProjectSessions, type LiveSession, type ProjectSessions, type ProjectSessionsDeps } from '../overview/project-sessions';
import { daysReader, gitReader, graphReader } from '../overview/readers/git';
import { hgReader } from '../overview/readers/hg';
import { planReader } from '../overview/readers/plan';
import { planSessionsReader } from '../overview/readers/plan-sessions';
import { mergedReader, worktreesReader } from '../overview/readers/worktrees';
import type { OverviewProject } from '../overview/reading';
import { ChosenRemotes } from '../overview/remotes';
import { MARKS_CHANGED, SessionMarks, VISIT_STARTED, Visits } from '../overview/visits';
import { beforeProjectDeleted } from '../project-hooks';
import { projectGitFolders } from '../projects';
import '../remote-overview';
import { activityReaders, type ActivityReadersDeps } from './overview-activity-wiring';
import { fileReaders, type FileReadersDeps } from './overview-files-wiring';
import { forgeAsker, forgeEdited, forgeReaders, type ForgeReadersDeps } from './overview-forge-wiring';
import { projectReaders, type ProjectReadersDeps } from './overview-project-wiring';
import { queueReaders } from './overview-queue-wiring';
import { sessionReaders, type SessionReadersDeps } from './overview-sessions-wiring';

export interface OverviewWiringDeps extends ProjectReadersDeps, SessionReadersDeps, ActivityReadersDeps {
  db: Pick<DbModule, 'listProjectFolders'> & ProjectSessionsDeps['db'] & SessionReadersDeps['db'] & FileReadersDeps['db'] & ForgeReadersDeps['db'];
  wrappers: Wrappers;
  emit: (channel: string, ...args: unknown[]) => void;
  activeSessions: ReadonlyMap<string, LiveSession & MarkedSession>;
  log: { warn: (...args: unknown[]) => void };
}

export interface Overview {
  layouts: OverviewLayouts;
  hub: SourceHub;
  visits: Visits;
  marks: SessionMarks;
}

type Warn = (message: string) => void;

/** What the readers of the hub and the recorder of the marks share. */
interface Shared {
  sessions: ProjectSessions;
  marks: SessionMarks;
  visits: Visits;
  remotes: ChosenRemotes;
  warn: Warn;
}

function createHub(deps: OverviewWiringDeps, { sessions, marks, visits, remotes, warn }: Shared): SourceHub {
  const { db, emit } = deps;
  const now = Date.now;
  const askForge = forgeAsker((projectId, service, folder) => remotes.of(projectId, service, folder));
  const ask = (channel: string, ...args: unknown[]): unknown => askForge(channel, args) ?? present(getHandler(channel), `handler of ${channel}`).fn(null, ...args);
  return createSourceHub({
    readers: {
      plan: planReader({ sessions, clientName }),
      planSessions: planSessionsReader({ pendingDiffs: listPendingDiffs, sessions, isArchived: (sessionId) => !!db.getMeta(sessionId)?.archived }),
      git: gitReader,
      graph: graphReader,
      worktrees: worktreesReader(sessions),
      merged: mergedReader,
      days: daysReader,
      hg: hgReader,
      ...forgeReaders(deps),
      ...sessionReaders(deps, { sessions, marks, visits }),
      ...fileReaders(deps, sessions),
      ...projectReaders(deps, sessions),
      ...activityReaders(deps, ask),
      ...queueReaders(db, sessions),
    },
    projectOf(projectId): OverviewProject | null {
      const project = db.getProject(projectId);
      return project && { id: project.id, name: project.name, root: project.root, folders: db.listProjectFolders(projectId).map(({ path }) => path) };
    },
    chosenRemotes: (projectId) => remotes.list(projectId),
    watch: (by, folder, ms) => (by === 'git' ? watchGit : watchHg)(folder, ms),
    ask,
    limit: createGitHubLimit({ now, hostOf: (projectId, folder, remote) => gitHubHostOf(folder, remote ?? remotes.of(projectId, 'github', folder)), resetOf: gitHubResetOf, warn }),
    emit,
    now,
    sessions,
    warn,
  });
}

/** The marks are written before the hub hears the same event, and it hears of each. */
function followSessions({ db, addSink, activeSessions }: OverviewWiringDeps, { sessions, marks, warn }: Shared, hub: SourceHub): void {
  const recorder = createMarksRecorder({
    marks,
    live: activeSessions,
    now: Date.now,
    warn,
    isListed: (sessionId) => db.getCachedSessionInfo(sessionId) !== null,
    changed: (sessionId) => {
      hub.hear(MARKS_CHANGED, [sessionId]);
    },
    hold: holdWrite,
  });
  addSink((channel, args) => {
    recorder.hear(channel, args);
  });
  beforeProjectDeleted(({ id }) => {
    const theirs = recorder.unwritten().filter((sessionId) => sessions.ownerOf(sessionId) === id);
    return {
      clean: () => {
        recorder.drop(theirs);
      },
    };
  });
  marks.sweep();
}

/** The visits, for the windows and the phones: while the database is compacted a look is kept with its time, and written after. */
const seenLater = (db: Pick<DbModule, 'getProject'>, visits: Visits): Pick<Visits, 'see'> => ({
  see(projectId, inView, at = Date.now()) {
    // By then the project may be deleted.
    const isHeld = holdWrite(() => {
      if (db.getProject(projectId)) visits.see(projectId, inView, at);
    });
    if (!isHeld) return visits.see(projectId, inView, at);
    const since = visits.of(projectId);
    return { sinceAt: since === null ? null : new Date(since).toISOString() };
  },
});

export function createOverview(ipcMain: Pick<IpcMainLike, 'handle'>, deps: OverviewWiringDeps): Overview {
  const { db, wrappers, emit, addSink, activeSessions, log } = deps;
  const warn: Warn = (message) => {
    log.warn('[overview]', message);
  };
  const layouts = new OverviewLayouts(db.database, { warn });
  const visits = new Visits(db.database, {
    started: (projectId) => {
      hub.hear(VISIT_STARTED, [projectId]);
    },
  });
  const marks = new SessionMarks(db.database);
  const remotes = new ChosenRemotes(db.database);
  const shared: Shared = { sessions: createProjectSessions({ db, live: activeSessions }), marks, visits, remotes, warn };
  const hub = createHub(deps, shared);
  connectForgeAnswers({
    chosenRemote: (projectId, service, folder) => remotes.of(projectId, service, folder),
    edited: (channel, projectId) => {
      forgeEdited(channel);
      hub.hear(channel, [projectId]);
    },
  });
  followSessions(deps, shared, hub);
  addSink((channel, args) => {
    hub.hear(channel, args);
  });
  registerOverview(ipcMain, wrappers, {
    layouts,
    hub,
    visits: seenLater(db, visits),
    isProject: (projectId) => db.getProject(projectId) !== null,
    layoutChanged: (projectId) => {
      emit('overview-layout-changed', projectId);
    },
    remotes,
    isGitFolder: (projectId, folder) => projectGitFolders(projectId).some(({ path }) => path === folder),
    remoteChosen: ({ projectId, service, path, remote }) => {
      emit('chosen-remote-changed', projectId, service, path, remote);
    },
    mayQuote: () => fieldsOf(db.getSetting('global'))['agentTextComputer'] !== false,
  });
  return { layouts, hub, visits, marks };
}
