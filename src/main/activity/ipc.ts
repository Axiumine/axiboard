// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity tab and the project's settings ask of the main process. Every
// argument comes from a page and is checked by hand here: a wrong one gets
// `{ error }`.
import fs from 'node:fs';
import type { ActionState, ActivitySearch, HistoryRequest, HistorySection } from '../../../shared/src/activity-types';
import { HISTORY_SECTIONS } from '../../../shared/src/activity-text';
import type { IpcMainInvokeEvent } from 'electron';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { isRecord } from './events';
import { historyText, type HistoryDeps, type HistoryProject } from './history';
import { registerMemory } from './memory-ipc';
import { createReviewer, type ReviewerDeps } from './review';
import type { ActivityService } from './service';
import { isSignalKind } from './signal-kinds';
import { dayOf, isActivityUse } from './store';
import { isList, isWhole, saidBy } from '../../common/unknown-values';
import { offerHistoryWriter } from '../download-history-writer';

export interface ActivityIpcDeps {
  service: ActivityService;
  /** The project with this id, or null. */
  projectOf: (projectId: string) => HistoryProject | null;
  /** Its index was turned on: the transcripts are read again. */
  readAgain: () => void;
  /** Tells every page that something of the project changed. */
  changed: (projectId: string) => void;
  review: Omit<ReviewerDeps, 'service'>;
  history: Omit<HistoryDeps, 'service'>;
  /** Asks where to save a file, in the window that asked; null when the user changes their mind. */
  askWhere: (event: IpcMainInvokeEvent, name: string) => Promise<string | null>;
}

type Bad = { error: string };
/** The answer for a project there is, else why not. */
type ForProject = <T>(projectId: unknown, answer: (project: HistoryProject) => T) => T | Bad;

const NO_PROJECT: Bad = { error: 'There is no such project.' };
const NOT_A_USE: Bad = { error: 'This is not a setting of the activity.' };
const NOTHING_CHOSEN: Bad = { error: 'Choose at least one thing to download.' };
const STATES: readonly unknown[] = ['open', 'ok', 'error', 'stopped'] satisfies ActionState[];
const SECTIONS = new Set<unknown>(HISTORY_SECTIONS.map(({ id }) => id));

/** An ISO time, or nothing for what is not one. */
export function timeOf(value: unknown): string | undefined {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? undefined : new Date(at).toISOString();
}

const textIn = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const countIn = (value: unknown): number | undefined => (isWhole(value) && value > 0 ? value : undefined);
const isState = (value: unknown): value is ActionState => STATES.includes(value);

/** A signal by its kind and its subject, which is taken as it is: it is compared with what was counted. */
const signalIn = (value: unknown): ActivitySearch['signal'] => (isRecord(value) && isSignalKind(value.kind) && typeof value.subject === 'string' ? { kind: value.kind, subject: value.subject } : undefined);

/** The fields that have a value. */
function given<T extends object>(fields: { [K in keyof T]: T[K] | undefined }): Partial<T> {
  const kept: Partial<T> = {};
  for (const key in fields) {
    const value = fields[key];
    if (value !== undefined) kept[key] = value;
  }
  return kept;
}

/** What a page (or a phone) looks for, with what is not understood left out. */
export function searchOf(raw: unknown): ActivitySearch {
  const asked = isRecord(raw) ? raw : {};
  return given<ActivitySearch>({
    text: textIn(asked.text),
    tool: textIn(asked.tool),
    sessionId: textIn(asked.sessionId),
    agentType: textIn(asked.agentType),
    state: isState(asked.state) ? asked.state : undefined,
    signal: signalIn(asked.signal),
    since: timeOf(asked.since),
    until: timeOf(asked.until),
    after: countIn(asked.after),
    limit: countIn(asked.limit),
  });
}

function historyOf(raw: unknown): HistoryRequest {
  const asked = isRecord(raw) ? raw : {};
  const sections = isList(asked.sections) ? asked.sections.filter((id): id is HistorySection => SECTIONS.has(id)) : [];
  return { sections, ...given<Omit<HistoryRequest, 'sections'>>({ since: timeOf(asked.since), until: timeOf(asked.until) }) };
}

/** A project's name as a part of a file's. */
const fileName = (name: string): string =>
  name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join('-') || 'project';

/** Writes the history where the user says. A file that could not be written whole is not left there. */
async function downloadHistory(deps: ActivityIpcDeps, askWhere: (name: string) => Promise<string | null>, { project, request }: { project: HistoryProject; request: HistoryRequest }) {
  const { service, history } = deps;
  const target = await askWhere(`${fileName(project.name)}-history-${dayOf(history.now().toISOString())}.md`);
  if (target === null) return { canceled: true as const };
  const partial = `${target}.partial`;
  try {
    await fs.promises.writeFile(partial, historyText({ service, ...history }, project, request));
    await fs.promises.rename(partial, target);
    return { saved: target };
  } catch (err) {
    await fs.promises.rm(partial, { force: true });
    return { error: `The history was not saved: ${saidBy(err)}` };
  }
}

export function registerActivity(ipcMain: IpcMainLike, { guarded, guardedEvent }: Wrappers, deps: ActivityIpcDeps): void {
  const { service } = deps;
  /** The answer for a project there is. */
  const forProject: ForProject = <T>(projectId: unknown, answer: (project: HistoryProject) => T): T | Bad => {
    const project = typeof projectId === 'string' ? deps.projectOf(projectId) : null;
    return project ? answer(project) : NO_PROJECT;
  };

  ipcMain.handle(
    'get-activity',
    guarded((projectId: unknown, options: unknown) => forProject(projectId, ({ id }) => service.overview(id, given<{ since?: string }>({ since: timeOf(isRecord(options) ? options.since : undefined) })))),
  );
  ipcMain.handle(
    'search-activity',
    guarded((projectId: unknown, search: unknown) => forProject(projectId, ({ id }) => service.search(id, searchOf(search)))),
  );
  ipcMain.handle(
    'get-activity-settings',
    guarded((projectId: unknown) => forProject(projectId, ({ id }) => service.settings(id))),
  );
  ipcMain.handle(
    'save-activity-setting',
    guarded((projectId: unknown, use: unknown, on: unknown) =>
      forProject(projectId, ({ id }) => {
        if (!isActivityUse(use)) return NOT_A_USE;
        const settings = service.saveSetting(id, use, on === true ? 'on' : 'off');
        if (use === 'index' && on === true) deps.readAgain();
        deps.changed(id);
        return settings;
      }),
    ),
  );
  const review = createReviewer({ ...deps.review, service });
  ipcMain.handle(
    'review-activity',
    guarded((projectId: unknown) =>
      forProject(projectId, async ({ id }) => {
        const started = await review(id);
        if (!('error' in started)) deps.changed(id);
        return started;
      }),
    ),
  );
  registerMemory(ipcMain, { guarded }, deps);
  registerHistory(ipcMain, { guardedEvent }, deps, forProject);
}

/** The history as a Markdown file, for the window that asked and for a paired device. */
function registerHistory(ipcMain: IpcMainLike, { guardedEvent }: Pick<Wrappers, 'guardedEvent'>, deps: ActivityIpcDeps, forProject: ForProject): void {
  const download = (askWhere: (name: string) => Promise<string | null>, projectId: unknown, raw: unknown) =>
    forProject(projectId, (project) => {
      const request = historyOf(raw);
      return request.sections.length ? downloadHistory(deps, askWhere, { project, request }) : NOTHING_CHOSEN;
    });
  ipcMain.handle(
    'download-history',
    guardedEvent((event: IpcMainInvokeEvent, projectId: unknown, raw: unknown) => download((name) => deps.askWhere(event, name), projectId, raw)),
  );
  // The same file for a paired device (remote-downloads.ts), where it says.
  offerHistoryWriter((projectId, raw, fileFor) => download((name) => Promise.resolve(fileFor(name)), projectId, raw));
}
