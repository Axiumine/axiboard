// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory tab asks of the main process: the state of a project's factory, the work it could take, an action on
// the engine, the settings, the files of a job and the preflight of a folder. Every argument comes from a page (or a
// phone) and is checked by hand here; a wrong one gets `{ error }`, never an exception reaching the engine.
import path from 'node:path';
import type { FactoryActionRequest, FactoryAnswer, FactoryModels } from '../../common/ipc/factory-api';
import { ACTION_LIMITS, JOB_MOVED_ON } from '../../common/factory/action-limits';
import type { FactoryAutonomy, FactoryLevel, FactorySource, HumanAction } from '../../common/factory/types';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { FactoryEngine } from './engine';
import type { JobFiles } from './job-files';
import { isList } from '../../common/unknown-values';

/** The OpenRouter side of the settings (app/factory-opencode.ts): its model list and its key, which the app keeps and never sends back. */
export interface OpenRouterIpc {
  models(options: { refresh?: boolean }): Promise<FactoryModels | { error: string }>;
  /** The answer comes when the keychain has answered, which can take as long as the user does. */
  setKey(key: string | null): Promise<FactoryAnswer>;
}

export interface FactoryIpcDeps {
  engine: FactoryEngine;
  files: Pick<JobFiles, 'list'>;
  projectIds(): string[];
  /** Where OpenCode is set up; without it the settings of OpenRouter answer that it is not. */
  openrouter?: OpenRouterIpc;
}

type Request<Op extends FactoryActionRequest['op']> = Extract<FactoryActionRequest, { op: Op }>;
type Bad = { error: string };
type Raw = Record<string, unknown>;

const SOURCES: readonly FactorySource[] = ['plan', 'todo', 'issue'];
const LEVELS: readonly FactoryLevel[] = ['spec', 'pr', 'merge'];
const AUTONOMIES: readonly FactoryAutonomy[] = ['manual', 'assisted', 'pr', 'merge'];
const CONSENTS: readonly Request<'consent'>['what'][] = ['enable', 'autopilot', 'merge', 'unprotected'];
const WRONG_ACTION: Bad = { error: 'This is not an action of the factory.' };
const NO_OPENROUTER: Bad = { error: 'OpenCode is not set up in this app.' };

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const isBad = (value: unknown): value is Bad => isRaw(value) && typeof value.error === 'string';

/** The id of a project the app knows, or the error that says it does not. */
function projectOf(deps: FactoryIpcDeps, projectId: unknown): { id: string } | Bad {
  if (!isText(projectId) || !deps.projectIds().includes(projectId)) return { error: 'There is no such project.' };
  return { id: projectId };
}

/** What the user does to a job, or null for anything that is not one of the six. */
function humanOf(raw: unknown): HumanAction | null {
  if (!isRaw(raw)) return null;
  switch (raw.op) {
    case 'answer':
    case 'feedback':
      return isText(raw.text) ? { op: raw.op, text: raw.text } : null;
    case 'reject':
      return typeof raw.reason === 'string' ? { op: 'reject', reason: raw.reason } : null;
    case 'approve-spec':
    case 'retry':
    case 'stop':
      return { op: raw.op };
    default:
      return null;
  }
}

/** The level of an enqueue request: nothing, or one of the three; null for anything else. */
function levelOf(level: unknown): { level?: FactoryLevel } | null {
  if (level === undefined) return {};
  const known = LEVELS.find((one) => one === level);
  return known ? { level: known } : null;
}

/** The folder of an enqueue request: nothing, or a full path; null for anything else. */
function folderOf(folder: unknown): { folder?: string } | null {
  if (folder === undefined) return {};
  return isText(folder) && path.isAbsolute(folder) ? { folder } : null;
}

function enqueueOf(raw: Raw): FactoryActionRequest | null {
  const { keys } = raw;
  const level = levelOf(raw.level);
  const folder = folderOf(raw.folder);
  if (!isList(keys) || !keys.every(isText) || level === null || folder === null) return null;
  return { op: 'enqueue', keys, ...level, ...folder };
}

function jobOf(raw: Raw): FactoryActionRequest | null {
  const action = humanOf(raw.action);
  if (!isText(raw.jobId) || action === null) return null;
  return isText(raw.stage) ? { op: 'job', jobId: raw.jobId, action, stage: raw.stage } : { op: 'job', jobId: raw.jobId, action };
}

/** Whether the job is in another stage than the one the request was made for (a request that names none, or a job not listed, is not stale). */
function movedOn(engine: FactoryEngine, projectId: string, jobId: string, stage: string | undefined): boolean {
  const now = stage === undefined ? undefined : engine.state(projectId).jobs.find((job) => job.id === jobId)?.stage;
  return now !== undefined && now !== stage;
}

function revokeOf(raw: Raw): FactoryActionRequest | null {
  const what = CONSENTS.find((one) => one === raw.what);
  return what ? { op: 'revoke', what } : null;
}

function consentOf(raw: Raw): FactoryActionRequest | null {
  const { typed } = raw;
  const what = CONSENTS.find((one) => one === raw.what);
  if (!what || (typed !== undefined && typeof typed !== 'string')) return null;
  const consent: Request<'consent'> = { op: 'consent', what };
  return typed === undefined ? consent : { ...consent, typed };
}

/** The level of autonomy to set: one of the four, the name typed for merging alone (optional) and whether to run the queue now (optional). */
function autonomyOf(raw: Raw): FactoryActionRequest | null {
  const { typed, runNow } = raw;
  const to = AUTONOMIES.find((one) => one === raw.to);
  if (!to) return null;
  if ((typed !== undefined && typeof typed !== 'string') || (runNow !== undefined && typeof runNow !== 'boolean')) return null;
  return { op: 'autonomy', to, ...(typed === undefined ? {} : { typed }), ...(runNow === undefined ? {} : { runNow }) };
}

/** Whether the project's code may go to Codex or OpenCode: the provider and on or off. */
function providerConsentOf(raw: Raw): FactoryActionRequest | null {
  const { provider, on } = raw;
  return (provider === 'codex' || provider === 'opencode') && typeof on === 'boolean' ? { op: 'provider-consent', provider, on } : null;
}

/** Whether the project offers OpenCode (experimental): on or off, nothing else. */
function opencodeOfferedOf(raw: Raw): FactoryActionRequest | null {
  return typeof raw.on === 'boolean' ? { op: 'opencode-offered', on: raw.on } : null;
}

/** The OpenRouter key to save, or null (forget it) for `key: null`; anything else is no request. */
function providerKeyOf(raw: Raw): FactoryActionRequest | null {
  const { provider, key } = raw;
  return provider === 'openrouter' && (key === null || typeof key === 'string') ? { op: 'provider-key', provider, key } : null;
}

/** One parser for each op: the request, built only from the fields checked, or null. */
const PARSERS = new Map<string, (raw: Raw) => FactoryActionRequest | null>(
  Object.entries({
    enqueue: enqueueOf,
    job: jobOf,
    pause: (raw) => (typeof raw.on === 'boolean' ? { op: 'pause', on: raw.on } : null),
    'stop-all': () => ({ op: 'stop-all' }),
    mark: (raw) => (isText(raw.key) && typeof raw.on === 'boolean' ? { op: 'mark', key: raw.key, on: raw.on } : null),
    consent: consentOf,
    revoke: revokeOf,
    'provider-consent': providerConsentOf,
    'provider-key': providerKeyOf,
    'opencode-offered': opencodeOfferedOf,
    autonomy: autonomyOf,
    'trust-bot': (raw) => (isText(raw.login) ? { op: 'trust-bot', login: raw.login } : null),
    seen: () => ({ op: 'seen' }),
    'open-session': (raw) => (isText(raw.jobId) ? { op: 'open-session', jobId: raw.jobId } : null),
  }),
);

/** The request a page sent, or null when it is not one. */
function requestOf(action: unknown): FactoryActionRequest | null {
  if (!isRaw(action) || typeof action.op !== 'string') return null;
  return PARSERS.get(action.op)?.(action) ?? null;
}

/** What each request does to the engine; the ones that only change its own state answer `{ ok: true }`. */
const PERFORM: { [Op in FactoryActionRequest['op']]: (engine: FactoryEngine, projectId: string, request: Request<Op>, deps: FactoryIpcDeps) => FactoryAnswer | Promise<FactoryAnswer> } = {
  enqueue: (engine, projectId, { keys, level, folder }) => engine.enqueue(projectId, keys, { ...(level === undefined ? {} : { level }), ...(folder === undefined ? {} : { folder }) }),
  job: (engine, projectId, { jobId, action, stage }) => (movedOn(engine, projectId, jobId, stage) ? { error: JOB_MOVED_ON } : engine.act(projectId, jobId, action)),
  consent: (engine, projectId, { what, typed }) => engine.consent(projectId, what, typed),
  revoke: (engine, projectId, { what }) => engine.revoke(projectId, what),
  'open-session': (engine, projectId, { jobId }) => engine.openSession(projectId, jobId),
  seen: (engine, projectId) => {
    engine.seen(projectId);
    return { ok: true };
  },
  'provider-consent': (engine, projectId, { provider, on }) => engine.providerConsent(projectId, provider, on),
  'opencode-offered': (engine, projectId, { on }) => engine.offerOpencode(projectId, on),
  'provider-key': (_engine, _projectId, { key }, deps) => deps.openrouter?.setKey(key) ?? NO_OPENROUTER,
  autonomy: (engine, projectId, { to, typed, runNow }) => engine.setAutonomy(projectId, to, { ...(typed === undefined ? {} : { typed }), ...(runNow === undefined ? {} : { runNow }) }),
  'trust-bot': (engine, projectId, { login }) => engine.trustBot(projectId, login),
  pause: (engine, projectId, { on }) => {
    engine.pause(projectId, on);
    return { ok: true };
  },
  mark: (engine, projectId, { key, on }) => {
    engine.setMark(projectId, key, on);
    return { ok: true };
  },
  'stop-all': (engine, projectId) => {
    engine.stopAll(projectId);
    return { ok: true };
  },
};

async function perform<Op extends FactoryActionRequest['op']>(deps: FactoryIpcDeps, projectId: string, op: Op, request: Request<Op>): Promise<FactoryAnswer> {
  return PERFORM[op](deps.engine, projectId, request, deps);
}

async function factoryAction(deps: FactoryIpcDeps, projectId: unknown, action: unknown): Promise<FactoryAnswer> {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  const request = requestOf(action);
  return request === null ? WRONG_ACTION : perform(deps, id, request.op, request);
}

/** The question to the factory, once the project and the text are known to be right. */
async function askFactory(deps: FactoryIpcDeps, projectId: unknown, text: unknown) {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  if (!isText(text)) return { error: 'Write what you want to ask.' };
  if (text.length > ACTION_LIMITS.question) return { error: `Keep the question under ${ACTION_LIMITS.question} characters.` };
  return deps.engine.ask(id, text);
}

async function workItems(deps: FactoryIpcDeps, projectId: unknown, source: unknown) {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  const known = SOURCES.find((one) => one === source);
  if (!known) return { error: 'The source of work is plan, todo or issue.' };
  return deps.engine.workItems(id, known);
}

function saveSettings(deps: FactoryIpcDeps, projectId: unknown, patch: unknown) {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  return isRaw(patch) ? deps.engine.saveSettings(id, patch) : { error: 'The settings to save are not an object.' };
}

/** The names of a job's files, and the text of the one asked for ('' asks for the names only). */
function jobFile(deps: FactoryIpcDeps, projectId: unknown, jobId: unknown, name: unknown) {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  if (!isText(jobId) || typeof name !== 'string') return { error: 'Say which file of which job.' };
  const names = deps.files.list(id, jobId);
  return { names, text: name === '' ? null : deps.engine.readFile(id, jobId, name) };
}

function preflight(deps: FactoryIpcDeps, projectId: unknown, folder: unknown) {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  return isText(folder) && path.isAbsolute(folder) ? deps.engine.preflight(id, folder) : { error: 'Say which folder, by its full path.' };
}

/** The model list of a provider (only OpenRouter has one), read again when `refresh` is true. */
function models(deps: FactoryIpcDeps, provider: unknown, options: unknown) {
  if (provider !== 'openrouter') return { error: 'Only OpenRouter has a model list.' };
  if (deps.openrouter === undefined) return NO_OPENROUTER;
  return deps.openrouter.models({ refresh: isRaw(options) && options.refresh === true });
}

/** Registers the eight handlers of the Factory tab; `get` hands over the engine when one asks. */
export function registerFactory(ipcMain: Pick<IpcMainLike, 'handle'>, wrappers: Pick<Wrappers, 'guarded'>, get: () => FactoryIpcDeps): void {
  const { guarded } = wrappers;
  ipcMain.handle(
    'get-factory-state',
    guarded((projectId: unknown) => {
      const deps = get();
      const found = projectOf(deps, projectId);
      return isBad(found) ? found : deps.engine.state(found.id);
    }),
  );
  ipcMain.handle(
    'get-factory-work-items',
    guarded((projectId: unknown, source: unknown) => workItems(get(), projectId, source)),
  );
  ipcMain.handle(
    'factory-action',
    guarded((projectId: unknown, action: unknown) => factoryAction(get(), projectId, action)),
  );
  ipcMain.handle(
    'save-factory-settings',
    guarded((projectId: unknown, patch: unknown) => saveSettings(get(), projectId, patch)),
  );
  ipcMain.handle(
    'read-factory-job-file',
    guarded((projectId: unknown, jobId: unknown, name: unknown) => jobFile(get(), projectId, jobId, name)),
  );
  ipcMain.handle(
    'ask-factory',
    guarded((projectId: unknown, text: unknown) => askFactory(get(), projectId, text)),
  );
  ipcMain.handle(
    'factory-preflight',
    guarded((projectId: unknown, folder: unknown) => preflight(get(), projectId, folder)),
  );
  ipcMain.handle(
    'factory-models',
    guarded((provider: unknown, options: unknown) => models(get(), provider, options)),
  );
}
