// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory tab asks of the main process: the state of a project's factory, the work it could take, an action on
// the engine, the settings, the files of a job and the preflight of a folder. Every argument comes from a page (or a
// phone) and is checked by hand here; a wrong one gets `{ error }`, never an exception reaching the engine.
import path from 'node:path';
import type { FactoryActionRequest, FactoryAnswer } from '../../common/ipc/factory-api';
import { ACTION_LIMITS } from '../../common/factory/action-limits';
import type { FactoryAutonomy, FactoryLevel, FactorySource, HumanAction } from '../../common/factory/types';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { FactoryEngine } from './engine';
import type { JobFiles } from './job-files';

export interface FactoryIpcDeps {
  engine: FactoryEngine;
  files: Pick<JobFiles, 'list'>;
  projectIds(): string[];
}

type Bad = { error: string };
type Raw = Record<string, unknown>;

const SOURCES: readonly string[] = ['plan', 'todo', 'issue'];
const LEVELS: readonly string[] = ['spec', 'pr', 'merge'];
const AUTONOMIES: readonly string[] = ['manual', 'assisted', 'pr', 'merge'];
const CONSENTS: readonly string[] = ['enable', 'autopilot', 'merge', 'unprotected'];
const WRONG_ACTION: Bad = { error: 'This is not an action of the factory.' };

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
  return typeof level === 'string' && LEVELS.includes(level) ? { level: level as FactoryLevel } : null;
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
  if (!Array.isArray(keys) || !keys.every(isText) || level === null || folder === null) return null;
  return { op: 'enqueue', keys, ...level, ...folder };
}

function jobOf(raw: Raw): FactoryActionRequest | null {
  const action = humanOf(raw.action);
  return isText(raw.jobId) && action !== null ? { op: 'job', jobId: raw.jobId, action } : null;
}

function revokeOf(raw: Raw): FactoryActionRequest | null {
  const { what } = raw;
  return typeof what === 'string' && CONSENTS.includes(what) ? ({ op: 'revoke', what } as FactoryActionRequest) : null;
}

function consentOf(raw: Raw): FactoryActionRequest | null {
  const { what, typed } = raw;
  if (typeof what !== 'string' || !CONSENTS.includes(what) || (typed !== undefined && typeof typed !== 'string')) return null;
  const consent = { op: 'consent', what } as Extract<FactoryActionRequest, { op: 'consent' }>;
  return typed === undefined ? consent : { ...consent, typed };
}

/** The level of autonomy to set: one of the four, the name typed for merging alone (optional) and whether to run the queue now (optional). */
function autonomyOf(raw: Raw): FactoryActionRequest | null {
  const { to, typed, runNow } = raw;
  if (typeof to !== 'string' || !AUTONOMIES.includes(to)) return null;
  if ((typed !== undefined && typeof typed !== 'string') || (runNow !== undefined && typeof runNow !== 'boolean')) return null;
  return { op: 'autonomy', to: to as FactoryAutonomy, ...(typed === undefined ? {} : { typed }), ...(runNow === undefined ? {} : { runNow }) };
}

/** Whether the project's code may go to Codex or OpenCode: the provider and on or off. */
function providerConsentOf(raw: Raw): FactoryActionRequest | null {
  const { provider, on } = raw;
  return (provider === 'codex' || provider === 'opencode') && typeof on === 'boolean' ? { op: 'provider-consent', provider, on } : null;
}

/** One parser for each op: the request, built only from the fields checked, or null. */
const PARSERS = new Map<string, (raw: Raw) => FactoryActionRequest | null>(Object.entries({
  enqueue: enqueueOf,
  job: jobOf,
  pause: (raw) => (typeof raw.on === 'boolean' ? { op: 'pause', on: raw.on } : null),
  'stop-all': () => ({ op: 'stop-all' }),
  mark: (raw) => (isText(raw.key) && typeof raw.on === 'boolean' ? { op: 'mark', key: raw.key, on: raw.on } : null),
  consent: consentOf,
  revoke: revokeOf,
  'provider-consent': providerConsentOf,
  autonomy: autonomyOf,
  'trust-bot': (raw) => (isText(raw.login) ? { op: 'trust-bot', login: raw.login } : null),
  seen: () => ({ op: 'seen' }),
  'open-session': (raw) => (isText(raw.jobId) ? { op: 'open-session', jobId: raw.jobId } : null),
}));

/** The request a page sent, or null when it is not one. */
function requestOf(action: unknown): FactoryActionRequest | null {
  if (!isRaw(action) || typeof action.op !== 'string') return null;
  return PARSERS.get(action.op)?.(action) ?? null;
}

type Request<Op extends FactoryActionRequest['op']> = Extract<FactoryActionRequest, { op: Op }>;
type Perform = (engine: FactoryEngine, projectId: string, request: FactoryActionRequest) => FactoryAnswer | Promise<FactoryAnswer>;

/** What each request does to the engine; the ones that only change its own state answer `{ ok: true }`. */
const PERFORM: { [Op in FactoryActionRequest['op']]: (engine: FactoryEngine, projectId: string, request: Request<Op>) => FactoryAnswer | Promise<FactoryAnswer> } = {
  enqueue: (engine, projectId, { keys, level, folder }) =>
    engine.enqueue(projectId, keys, { ...(level === undefined ? {} : { level }), ...(folder === undefined ? {} : { folder }) }),
  job: (engine, projectId, { jobId, action }) => engine.act(projectId, jobId, action),
  consent: (engine, projectId, { what, typed }) => engine.consent(projectId, what, typed),
  revoke: (engine, projectId, { what }) => engine.revoke(projectId, what),
  'open-session': (engine, projectId, { jobId }) => engine.openSession(projectId, jobId),
  seen: (engine, projectId) => { engine.seen(projectId); return { ok: true }; },
  // Codex and OpenCode as stage providers come with the engine's next part.
  'provider-consent': (engine, projectId, { provider, on }) => engine.providerConsent(projectId, provider, on),
  'provider-key': () => ({ error: 'Not available yet.' }),
  autonomy: (engine, projectId, { to, typed, runNow }) =>
    engine.setAutonomy(projectId, to, { ...(typed === undefined ? {} : { typed }), ...(runNow === undefined ? {} : { runNow }) }),
  'trust-bot': (engine, projectId, { login }) => engine.trustBot(projectId, login),
  pause: (engine, projectId, { on }) => { engine.pause(projectId, on); return { ok: true }; },
  mark: (engine, projectId, { key, on }) => { engine.setMark(projectId, key, on); return { ok: true }; },
  'stop-all': (engine, projectId) => { engine.stopAll(projectId); return { ok: true }; },
};

async function perform(engine: FactoryEngine, projectId: string, request: FactoryActionRequest): Promise<FactoryAnswer> {
  return (PERFORM[request.op] as Perform)(engine, projectId, request);
}

async function factoryAction(deps: FactoryIpcDeps, projectId: unknown, action: unknown): Promise<FactoryAnswer> {
  const found = projectOf(deps, projectId);
  if (isBad(found)) return found;
  const { id } = found;
  const request = requestOf(action);
  return request === null ? WRONG_ACTION : perform(deps.engine, id, request);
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
  if (typeof source !== 'string' || !SOURCES.includes(source)) return { error: 'The source of work is plan, todo or issue.' };
  return deps.engine.workItems(id, source as FactorySource);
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

/** Registers the eight handlers of the Factory tab; `get` hands over the engine when one asks. */
export function registerFactory(ipcMain: Pick<IpcMainLike, 'handle'>, wrappers: Pick<Wrappers, 'guarded'>, get: () => FactoryIpcDeps): void {
  const { guarded } = wrappers;
  ipcMain.handle('get-factory-state', guarded((projectId: unknown) => {
    const deps = get();
    const found = projectOf(deps, projectId);
    return isBad(found) ? found : deps.engine.state(found.id);
  }));
  ipcMain.handle('get-factory-work-items', guarded((projectId: unknown, source: unknown) => workItems(get(), projectId, source)));
  ipcMain.handle('factory-action', guarded((projectId: unknown, action: unknown) => factoryAction(get(), projectId, action)));
  ipcMain.handle('save-factory-settings', guarded((projectId: unknown, patch: unknown) => saveSettings(get(), projectId, patch)));
  ipcMain.handle('read-factory-job-file', guarded((projectId: unknown, jobId: unknown, name: unknown) => jobFile(get(), projectId, jobId, name)));
  ipcMain.handle('ask-factory', guarded((projectId: unknown, text: unknown) => askFactory(get(), projectId, text)));
  ipcMain.handle('factory-preflight', guarded((projectId: unknown, folder: unknown) => preflight(get(), projectId, folder)));
  // OpenRouter's model list comes with the engine's next part.
  ipcMain.handle('factory-models', guarded(() => ({ error: 'Not available yet.' })));
}
