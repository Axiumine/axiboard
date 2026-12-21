// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's software factory for a paired phone: its state (get-factory-state), what a person does to it (factory-action),
// the work it could take (get-factory-work-items), its settings (save-factory-settings), the check of a folder
// (factory-preflight), the models of OpenRouter (factory-models), the files of a job (read-factory-job-file) and Ask the factory
// (ask-factory, answered by the Factory tab's own handler). A phone does what the Factory tab does, over the same encrypted
// connection that can already open a terminal: consents, the level of autonomy, settings, providers, trusted bots, queueing and
// marking work. The engine keeps every rule of its own (the project's name typed for merging alone, a protected
// base branch, never Axiboard's own repository, consent before anything runs), and every field is checked before the engine
// hears of it (remote-factory-checks.ts): an op or a field that is not listed there is refused, and a folder the settings or a check
// name must be one of the project's own (or one its settings already held). The OpenRouter key goes in and is
// never sent back. The engine is handed over when the factory is built (bindRemoteFactory, factory-wiring.ts); the methods
// answer { error } before that. Phones hear 'factory-changed' with the project's id.

import { allow, allowEvent } from './remote-api';
import { MAX_FILE_CHARS, isAction, isFileOptions, isId, isJobFileName, isJobId, isSettingsPatch, nonBlank } from './remote-factory-checks';
import { fields, isBool, oneOf, optional } from './remote-checks';
import { toStateDto } from './remote-factory-dto';
import { ACTION_LIMITS, JOB_MOVED_ON } from '../common/factory/action-limits';
import { autonomyOfSettings, raisesAutonomy } from '../common/factory/settings';
import { LEVEL_CHANGED } from '../../shared/src/factory-consent-text';
import { autonomyLabel } from '../../shared/src/factory-labels';
import type { FactoryAnswer } from '../common/ipc/factory-api';
import type { FactoryAutonomy, FactoryLevel, FactorySource, WorkItem } from '../common/factory/types';
import type { FactoryEngine } from './factory/engine-types';
import type { JobFiles } from './factory/job-files';
import type { FactoryActionAnswer, FactoryJobFileDto, FactoryJobFileOptions, FactoryRemoteAction, FactorySettingsPatchDto, FactoryStateDto, FactoryWorkItemDto } from '../../shared/src/remote/dto-factory';

/** What the phone's methods use of the engine, and the projects it may name. */
interface RemoteFactoryDeps {
  engine: Pick<
    FactoryEngine,
    | 'state' | 'enqueue' | 'act' | 'pause' | 'stopAll' | 'setMark' | 'setAutonomy' | 'providerConsent' | 'consent' | 'revoke' | 'trustBot' | 'offerOpencode' | 'seen'
    | 'workItems' | 'saveSettings' | 'preflight' | 'readFile'
  >;
  /** The names of a job's files. */
  files: Pick<JobFiles, 'list'>;
  /** The OpenRouter key, kept by the app: it can be set and forgotten from here, and is never read back. */
  openrouter?: { setKey(key: string | null): Promise<FactoryAnswer> };
  projectIds(): string[];
  /** The folders (absolute paths) of the project's repositories: the only ones a phone may name. */
  projectFolders(projectId: string): string[];
}

const NOT_RUNNING = { error: 'The factory is not running on this computer.' };
const NO_PROJECT = { error: 'There is no such project.' };
const MOVED_ON = { error: JOB_MOVED_ON };
const NO_FOLDER = { error: "That folder is not one of the project's folders." };
const NO_OPENROUTER = { error: 'OpenCode is not set up in this app.' };

const sources = oneOf('plan', 'todo', 'issue');

let bound: RemoteFactoryDeps | null = null;

/** Gives the methods the engine; the returned function takes it back (only if it is still the one given). */
function bindRemoteFactory(deps: RemoteFactoryDeps): () => void {
  bound = deps;
  return () => {
    if (bound === deps) bound = null;
  };
}

type Bad = { error: string };

/** The engine, for a project this computer has; or why there is none. */
function depsFor(projectId: string): RemoteFactoryDeps | Bad {
  if (bound === null) return NOT_RUNNING;
  return bound.projectIds().includes(projectId) ? bound : NO_PROJECT;
}

/** The job's stage on the computer now, or undefined for a job it does not know. */
const stageOf = (deps: RemoteFactoryDeps, projectId: string, jobId: string) => deps.engine.state(projectId).jobs.find(job => job.id === jobId)?.stage;

/** The level of work a phone queues: the one it names, else the project's, but an older phone (it names none) never merges alone. */
function phoneLevel(projectLevel: FactoryLevel, asked: FactoryLevel | null | undefined): FactoryLevel {
  if (asked) return asked;
  return projectLevel === 'merge' ? 'pr' : projectLevel;
}

/**
 * Why the level cannot be changed on what the phone saw, or null. A phone that names the level it saw is left alone when the
 * engine is at another one; one that names none (an older phone) may step down but never up: a raise is always of a level seen.
 */
function levelProblem(now: FactoryAutonomy, from: FactoryAutonomy | undefined, to: FactoryAutonomy): { error: string } | null {
  if (from === undefined) return raisesAutonomy(now, to) ? { error: 'Update Axiboard on this phone to raise the level of autonomy.' } : null;
  return from === now ? null : { error: `${LEVEL_CHANGED} ${autonomyLabel(now)}. Look again.` };
}

/** What each op does to the engine, the one answer of the factory (`{ ok }` or `{ error }`). */
type Perform<Op extends FactoryRemoteAction['op']> = (deps: RemoteFactoryDeps, projectId: string, action: Extract<FactoryRemoteAction, { op: Op }>) => FactoryActionAnswer | Promise<FactoryActionAnswer>;

const PERFORM: { [Op in FactoryRemoteAction['op']]: Perform<Op> } = {
  job: ({ engine }, projectId, { jobId, action }) => engine.act(projectId, jobId, action),
  enqueue: ({ engine }, projectId, { keys, level, folder }) =>
    engine.enqueue(projectId, keys, { level: phoneLevel(engine.state(projectId).settings.level, level), ...(folder === undefined ? {} : { folder }) }),
  pause: ({ engine }, projectId, { on }) => { engine.pause(projectId, on); return { ok: true }; },
  mark: ({ engine }, projectId, { key, on }) => { engine.setMark(projectId, key, on); return { ok: true }; },
  'stop-all': ({ engine }, projectId) => { engine.stopAll(projectId); return { ok: true }; },
  autonomy: ({ engine }, projectId, { from, to, typed, runNow }) =>
    levelProblem(autonomyOfSettings(engine.state(projectId).settings), from, to)
    ?? engine.setAutonomy(projectId, to, { ...(typed === undefined ? {} : { typed }), ...(runNow === undefined ? {} : { runNow }) }),
  consent: ({ engine }, projectId, { what, typed }) => engine.consent(projectId, what, typed),
  revoke: ({ engine }, projectId, { what }) => engine.revoke(projectId, what),
  'provider-consent': ({ engine }, projectId, { provider, on }) => engine.providerConsent(projectId, provider, on),
  'opencode-offered': ({ engine }, projectId, { on }) => engine.offerOpencode(projectId, on),
  'provider-key': ({ openrouter }, _projectId, { key }) => openrouter?.setKey(key) ?? NO_OPENROUTER,
  'trust-bot': ({ engine }, projectId, { login }) => engine.trustBot(projectId, login),
  seen: ({ engine }, projectId) => { engine.seen(projectId); return { ok: true }; },
};

/** An action on a job asks for the stage the phone saw, when it says: a job that moved on is left alone. */
function stale(deps: RemoteFactoryDeps, projectId: string, action: FactoryRemoteAction): boolean {
  if (action.op !== 'job' || !action.stage) return false;
  const now = stageOf(deps, projectId, action.jobId);
  return now !== undefined && now !== action.stage;
}

async function factoryAction(_client: unknown, projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  const deps = depsFor(projectId);
  if ('error' in deps) return deps;
  if (stale(deps, projectId, action)) return MOVED_ON;
  return perform(action.op, deps, projectId, action);
}

/** `op` names the entry, so that the action is the one the entry takes. */
function perform<Op extends FactoryRemoteAction['op']>(op: Op, deps: RemoteFactoryDeps, projectId: string, action: Extract<FactoryRemoteAction, { op: Op }>): FactoryActionAnswer | Promise<FactoryActionAnswer> {
  return PERFORM[op](deps, projectId, action);
}

function getFactoryState(_client: unknown, projectId: string): FactoryStateDto | Bad {
  const deps = depsFor(projectId);
  return 'error' in deps ? deps : toStateDto(deps.engine.state(projectId));
}

/** A work item as the phone lists it: without its text. */
const listed = (item: WorkItem): FactoryWorkItemDto => {
  const shown: FactoryWorkItemDto & { body?: string } = { ...item };
  delete shown.body;
  return shown;
};

async function getWorkItems(_client: unknown, projectId: string, source: FactorySource): Promise<FactoryWorkItemDto[] | Bad> {
  const deps = depsFor(projectId);
  return 'error' in deps ? deps : (await deps.engine.workItems(projectId, source)).map(listed);
}

/** Whether the patch names a default folder or folder settings that are not the project's, and that the settings did not already hold. */
function namesOutsideFolder(deps: RemoteFactoryDeps, projectId: string, patch: FactorySettingsPatchDto): boolean {
  const { settings } = deps.engine.state(projectId);
  const known = new Set([...deps.projectFolders(projectId), ...Object.keys(settings.folders), ...(settings.defaultFolder ? [settings.defaultFolder] : [])]);
  const named = [...(patch.defaultFolder ? [patch.defaultFolder] : []), ...Object.keys(patch.folders ?? {})];
  return named.some(folder => !known.has(folder));
}

function saveSettings(_client: unknown, projectId: string, patch: FactorySettingsPatchDto) {
  const deps = depsFor(projectId);
  if ('error' in deps) return deps;
  return namesOutsideFolder(deps, projectId, patch) ? NO_FOLDER : deps.engine.saveSettings(projectId, patch);
}

async function preflight(_client: unknown, projectId: string, folder: string) {
  const deps = depsFor(projectId);
  if ('error' in deps) return deps;
  return deps.projectFolders(projectId).includes(folder) ? deps.engine.preflight(projectId, folder) : NO_FOLDER;
}

/** The text a read of a job's file carries: the whole of it up to the limit, or its last `tail` characters from the next line. */
function cutText(text: string, options: FactoryJobFileOptions | undefined): Pick<FactoryJobFileDto, 'text' | 'truncated'> {
  const tail = options?.tail;
  if (tail !== undefined && text.length > tail) {
    const end = text.slice(-tail);
    const line = end.indexOf('\n');
    return { text: line < 0 ? end : end.slice(line + 1), truncated: true };
  }
  return text.length > MAX_FILE_CHARS ? { text: text.slice(0, MAX_FILE_CHARS), truncated: true } : { text };
}

/** The names of a job's files, and the text of the one asked for ('' asks for the names only). */
function readJobFile(_client: unknown, projectId: string, ...rest: [jobId: string, name: string, options?: FactoryJobFileOptions]): FactoryJobFileDto | Bad {
  const [jobId, name, options] = rest;
  const deps = depsFor(projectId);
  if ('error' in deps) return deps;
  const names = deps.files.list(projectId, jobId);
  const text = name === '' ? null : deps.engine.readFile(projectId, jobId, name);
  return text === null ? { names, text: null } : { names, ...cutText(text, options) };
}

allow('get-factory-state', [isId], { run: getFactoryState });
allow('factory-action', [isId, isAction], { run: factoryAction });
allow('get-factory-work-items', [isId, sources], { run: getWorkItems });
allow('save-factory-settings', [isId, isSettingsPatch], { run: saveSettings });
allow('factory-preflight', [isId, nonBlank(ACTION_LIMITS.path)], { run: preflight });
allow('read-factory-job-file', [isId, isJobId, isJobFileName, optional(isFileOptions)], { run: readJobFile });
// Answered by the Factory tab's own handlers (IPC): the question only proposes, and a proposal runs through factory-action; the model list is OpenRouter's.
allow('ask-factory', [isId, nonBlank(ACTION_LIMITS.question)]);
allow('factory-models', [oneOf('openrouter'), optional(fields({ refresh: isBool }))]);
allowEvent('factory-changed');

export { bindRemoteFactory };
export type { RemoteFactoryDeps };
