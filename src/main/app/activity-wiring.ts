// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of the agents, put together from what main.ts has: its database,
// its projects and their plans, the indexing worker that reads the transcripts,
// the launcher that starts a review, the dialog that says where a history goes.
// Registers what the Activity tab, the settings and a paired phone ask
// (activity/ipc.ts, remote-activity.ts), and gives the sessions' tools their
// source (manage/activity-tools.ts).
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, Dialog, IpcMainInvokeEvent } from 'electron';
import type { ActivityProgress } from '../../../shared/src/activity-types';
import { originOf, originWords, starterIdOf } from '../../../shared/src/session-origin';
import type { ActivityCounts, CountAsk } from '../activity/counts';
import type { HistoryDeps, HistoryProject } from '../activity/history';
import type { PrdSpec } from '../activity/history-prd';
import { registerActivity } from '../activity/ipc';
import { redact } from '../activity/redact';
import type { ReviewDeps } from '../activity/review';
import { withReviews } from '../activity/scheduled-review';
import { ActivityService } from '../activity/service';
import type { Sink } from '../broadcast';
import type { DbModule, ScheduleReaders } from '../main-types';
import { isClientId } from '../external/client-id';
import { createJobFiles } from '../factory/job-files';
import { FactoryStore } from '../factory/store';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { ActivitySource } from '../manage/activity-tools';
import { parseMessageWindows } from '../message-windows';
import { onSessionFiled } from '../project-hooks';
import type * as Projects from '../projects';
import type { TranscriptReads } from '../transcript-reads';
import '../remote-activity';
import { isRunning, wireHandoffs, type HandoffWiringDeps } from './handoff-wiring';
import { wireSessionPullRequests, type SessionPullRequestsWiringDeps } from './session-pull-requests-wiring';

/** What main.ts has when this is made. What it keeps in a `let` comes as a function. */
export interface ActivityWiringDeps {
  db: DbModule;
  projects: typeof Projects & ScheduleReaders;
  indexer: SessionPullRequestsWiringDeps['indexer'] & { activity(scope?: 'found' | 'all'): unknown };
  launcher: ReviewDeps['launcher'] & HandoffWiringDeps['launcher'];
  settingsFor: ReviewDeps['settingsFor'];
  transcripts: Pick<TranscriptReads, 'action' | 'lastMessages'>;
  wrappers: Wrappers;
  dialog: Pick<Dialog, 'showSaveDialog'>;
  windowOf: (sender: IpcMainInvokeEvent['sender']) => BrowserWindow | null;
  downloads: () => string;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  appVersion: string;
}

export interface ActivityParts extends ActivitySource {
  /** The projects, for whoever starts a schedule: a review of the harness is prepared as it starts (activity/scheduled-review.ts). */
  scheduling: typeof Projects;
  /** The indexing worker read some more of the transcripts. */
  onRead(progress: { read: number; left: number }): void;
}

const CHANGED = 'activity-changed';
/** Pages hear of what is read at most this often: a working session writes all the time. */
const TELL_MS = 3000;
/** Fewer transcripts than this are read before anyone notices. */
const WORTH_TELLING = 20;

/** How the reading of the past goes, from the turns of the worker. */
class Reading {
  #total = 0;
  #left = 0;

  onRead({ read, left }: { read: number; left: number }): void {
    this.#total = left + (this.#left > 0 ? this.#total - this.#left + read : read);
    this.#left = left;
  }

  progress(): ActivityProgress | null {
    return this.#left >= WORTH_TELLING ? { done: this.#total - this.#left, total: this.#total } : null;
  }
}

/** Calls at once, then once more at the end of each pause in which it was called. */
function atMostEvery(ms: number, call: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isWanted = false;
  const run = (): void => {
    isWanted = false;
    timer = setTimeout(() => {
      timer = null;
      if (isWanted) run();
    }, ms);
    timer.unref();
    call();
  };
  return () => {
    if (timer) isWanted = true;
    else run();
  };
}

function readIfThere(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/** The specs of the factory's jobs that were not turned down. */
function specsOf(store: FactoryStore, files: ReturnType<typeof createJobFiles>, projectId: string): PrdSpec[] {
  return store
    .listJobs(projectId)
    .filter((job) => job.stage !== 'rejected')
    .flatMap((job) => {
      const text = files.read(projectId, job.id, 'spec.md');
      return text ? [{ title: job.item.title, stage: job.stage, text, ...(job.pr && { pullRequest: job.pr.url }) }] : [];
    });
}

/** Who started a session, in words that go after "Started by". */
function starterOf(launchedBy: string | null | undefined, scheduleId: string | null | undefined): string {
  if (starterIdOf(launchedBy)) return isClientId(launchedBy) ? 'an app outside Axiboard' : 'another session';
  if (scheduleId) return 'a schedule';
  const origin = originWords(originOf(launchedBy));
  return origin ? `you, ${origin.how}` : 'you';
}

/** What the history tells beside the actions: the plan, the brief and the specs, and where a session comes from. */
function historySources({ db, projects, appVersion }: ActivityWiringDeps): Omit<HistoryDeps, 'service'> {
  const jobs = new FactoryStore(db.database);
  const files = createJobFiles(path.join(db.DATA_DIR, 'factory', 'jobs'));
  return {
    appVersion,
    now: () => new Date(),
    prdOf({ id, folders: [root = ''] }) {
      const plan = projects.planTools().read(id);
      const { phases, todos } = 'error' in plan ? { phases: [], todos: [] } : plan;
      return { brief: readIfThere(path.join(root, 'CLAUDE.md')), phases, todos, specs: specsOf(jobs, files, id) };
    },
    originOf(sessionId) {
      const { launchedBy, scheduleId } = db.getMeta(sessionId) ?? {};
      const cached = db.getCachedSessionInfo(sessionId);
      const prompt = cached && (parseMessageWindows(cached).head[0] ?? cached.firstPrompt);
      return { startedBy: starterOf(launchedBy, scheduleId), firstPrompt: prompt ? redact(prompt) : null };
    },
  };
}

/** What becomes of the sessions: one gets its real id, and more of them may be of a project, the only ones that are read. */
function followSessions(ipcMain: IpcMainLike, deps: ActivityWiringDeps, { service, readAgain }: { service: ActivityService; readAgain: () => void }): void {
  const { addSink, projects } = deps;
  const { store } = service;
  wireHandoffs(ipcMain, { ...deps, service });
  wireSessionPullRequests(ipcMain, deps);
  addSink((channel, [oldId, newId]) => {
    if (channel === 'session-detected') store.rekeyReview(String(oldId), String(newId));
  });
  projects.onProjectCreated(readAgain);
  onSessionFiled(readAgain);
}

/** Counts in the indexing worker, between its other jobs. */
const countIn =
  (indexer: ActivityWiringDeps['indexer']) =>
  async (ask: CountAsk): Promise<ActivityCounts> => {
    const result = await indexer.maintain({ kind: 'count-activity', ...ask });
    if ('counted' in result) return result.counted;
    throw new Error('error' in result ? result.error : 'The activity was not counted.');
  };

/** The open todos of a project, from its plan. */
const todosIn = (projects: ActivityWiringDeps['projects']) => (projectId: string) => {
  const plan = projects.planTools().read(projectId);
  return 'error' in plan ? [] : plan.todos;
};

/** A project as the history names it, with the folders attached to it. */
const projectIn =
  (db: ActivityWiringDeps['db']) =>
  (projectId: string): HistoryProject | null => {
    const project = db.getProject(projectId);
    return project && { id: project.id, name: project.name, folders: [project.root, ...db.listProjectFolders(projectId).map((folder) => folder.path)] };
  };

export function createActivity(ipcMain: IpcMainLike, deps: ActivityWiringDeps): ActivityParts {
  const { db, projects, indexer, transcripts, wrappers, dialog, windowOf, downloads, emit, settingsFor, launcher } = deps;
  const reading = new Reading();
  const service = new ActivityService({
    database: db.database,
    db,
    progress: () => reading.progress(),
    count: countIn(indexer),
    todosOf: todosIn(projects),
  });
  const projectOf = projectIn(db);

  const changed = (projectId: string): void => {
    emit(CHANGED, projectId);
  };
  const readAgain = (): void => {
    void indexer.activity('all');
  };
  const reviewing = { settingsFor, now: () => new Date(), newId: () => randomUUID().slice(0, 8) };

  registerActivity(ipcMain, wrappers, {
    service,
    projectOf,
    changed,
    readAgain,
    review: { ...reviewing, launcher, isRunning, placeOf: (projectId) => projects.resolveScheduleContext({ projectId, trackId: null }) },
    history: historySources(deps),
    async askWhere(event, name) {
      const win = windowOf(event.sender);
      if (!win) return null;
      const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Download the history', defaultPath: path.join(downloads(), name), filters: [{ name: 'Markdown', extensions: ['md'] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
      return canceled || !filePath ? null : filePath;
    },
  });
  followSessions(ipcMain, deps, { service, readAgain });

  const tell = atMostEvery(TELL_MS, () => {
    emit(CHANGED, null);
  });
  return {
    service,
    scheduling: withReviews(projects, { ...reviewing, service }, changed),
    onRead(progress) {
      reading.onRead(progress);
      if (progress.read) tell();
    },
    readText: ({ path: file, cli, callId, sessionId }) => transcripts.action({ sessionId, runtime: cli }, { path: file, callId }),
  };
}
