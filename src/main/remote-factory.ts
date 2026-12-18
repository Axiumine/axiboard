// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's software factory for a paired phone: its state (get-factory-state), what a person does to it
// (factory-action) and Ask the factory (ask-factory, answered by the Factory tab's own handler). A phone may answer
// a job, send feedback, approve a spec, retry, reject or stop it, queue work, mark it, pause the factory, stop
// everything, lower the level of autonomy and take back the consent that the project's code goes to Codex or OpenCode. It may never give a consent (typed on the computer), change a
// setting (a setting can be a shell command), raise the autonomy, trust a bot, queue work to merge alone, open a session or
// read a job's files: those ops are not in the list, and a request that names one is refused before the engine is called.
// The engine is handed over when the factory is built (bindRemoteFactory, factory-wiring.ts); the methods
// answer { error } before that. Phones hear 'factory-changed' with the project's id.

import { allow, allowEvent, type Check } from './remote-api';
import { fields, isBool, isPlainObject, isString, isText, oneOf, optional, arrayOf } from './remote-checks';
import { toStateDto } from './remote-factory-dto';
import { ACTION_LIMITS } from '../common/factory/action-limits';
import { autonomyOfSettings, raisesAutonomy } from '../common/factory/settings';
import type { FactoryLevel } from '../common/factory/types';
import type { FactoryEngine } from './factory/engine-types';
import type { FactoryActionAnswer, FactoryRemoteAction, FactoryStateDto } from '../../shared/src/remote/dto-factory';

/** What the phone's methods use of the engine, and the projects it may name. */
interface RemoteFactoryDeps {
  engine: Pick<FactoryEngine, 'state' | 'enqueue' | 'act' | 'pause' | 'stopAll' | 'setMark' | 'setAutonomy' | 'providerConsent'>;
  projectIds(): string[];
}

const NOT_RUNNING = { error: 'The factory is not running on this computer.' };
const NO_PROJECT = { error: 'There is no such project.' };
const MOVED_ON = { error: 'This job moved on since you looked: refresh and look again.' };
const RAISE_ON_COMPUTER = { error: 'Raising the autonomy is done on the computer.' };
const MARK_ON_COMPUTER = { error: 'Work that is marked here merges alone: mark it on the computer.' };

const STAGES = ['queued', 'intake', 'needs-info', 'spec', 'build', 'gate', 'review', 'approve', 'merging', 'pr-ready', 'needs-human', 'merged', 'rejected', 'stopped'];

const isId = isString(200);
const isKey = isString(ACTION_LIMITS.key);
const nonBlank = (max: number): Check => v => typeof v === 'string' && v.trim() !== '' && v.length <= max;

/** A check that picks the one of `checks` named by the value's `op`; an op not in the list is refused. */
const byOp = (checks: Map<string, Check>): Check => v => isPlainObject(v) && typeof v.op === 'string' && checks.get(v.op)?.(v) === true;

const noArguments = (op: string): Check => fields({ op: oneOf(op) }, ['op']);

const isJobAction = byOp(new Map<string, Check>([
  ['answer', fields({ op: oneOf('answer'), text: nonBlank(ACTION_LIMITS.text) }, ['op', 'text'])],
  ['feedback', fields({ op: oneOf('feedback'), text: nonBlank(ACTION_LIMITS.text) }, ['op', 'text'])],
  ['reject', fields({ op: oneOf('reject'), reason: isText(ACTION_LIMITS.reason) }, ['op', 'reason'])],
  ['approve-spec', noArguments('approve-spec')],
  ['retry', noArguments('retry')],
  ['stop', noArguments('stop')],
]));

// Never consent, revoke, trust-bot, seen, open-session, provider-consent on or opencode-offered (OpenCode is turned on at the computer): nothing here names them, and an op that is not here is refused.
const isAction = byOp(new Map<string, Check>([
  ['job', fields({ op: oneOf('job'), jobId: isId, action: isJobAction, stage: optional(oneOf(...STAGES)) }, ['op', 'jobId', 'action'])],
  ['pause', fields({ op: oneOf('pause'), on: isBool }, ['op', 'on'])],
  ['stop-all', noArguments('stop-all')],
  ['mark', fields({ op: oneOf('mark'), key: isKey, on: isBool }, ['op', 'key', 'on'])],
  // Down only: the check below refuses a step up, and the level `merge` or `pr` is not a value a phone may name.
  ['autonomy', fields({ op: oneOf('autonomy'), to: oneOf('manual', 'assisted') }, ['op', 'to'])],
  ['enqueue', fields({ op: oneOf('enqueue'), keys: arrayOf(isKey, ACTION_LIMITS.keys), level: optional(oneOf('spec', 'pr')) }, ['op', 'keys'])],
  // Taking the consent back only: giving it is typed on the computer.
  ['provider-consent', fields({ op: oneOf('provider-consent'), provider: oneOf('codex', 'opencode'), on: oneOf(false) }, ['op', 'provider', 'on'])],
]));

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

/** The level of work a phone queues: the one it names, else the project's, but never merging alone (that is typed on the computer). */
function phoneLevel(projectLevel: FactoryLevel, asked: FactoryLevel | null | undefined): FactoryLevel {
  if (asked) return asked;
  return projectLevel === 'merge' ? 'pr' : projectLevel;
}

/** Lowers the level of autonomy; a phone never raises it (that asks for consent, typed on the computer). */
async function lowerAutonomy(engine: RemoteFactoryDeps['engine'], projectId: string, to: 'manual' | 'assisted'): Promise<FactoryActionAnswer> {
  if (raisesAutonomy(autonomyOfSettings(engine.state(projectId).settings), to)) return RAISE_ON_COMPUTER;
  const answer = await engine.setAutonomy(projectId, to, {});
  return 'error' in answer ? answer : { ok: true };
}

async function perform({ engine }: RemoteFactoryDeps, projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  switch (action.op) {
    case 'job':
      return engine.act(projectId, action.jobId, action.action);
    case 'enqueue':
      return engine.enqueue(projectId, action.keys, { level: phoneLevel(engine.state(projectId).settings.level, action.level) });
    case 'pause':
      engine.pause(projectId, action.on);
      return { ok: true };
    case 'mark':
      // The autopilot queues a mark at the project's level: at the level that merges alone, a mark from a phone would be work that does.
      if (action.on && engine.state(projectId).settings.level === 'merge') return MARK_ON_COMPUTER;
      engine.setMark(projectId, action.key, action.on);
      return { ok: true };
    case 'stop-all':
      engine.stopAll(projectId);
      return { ok: true };
    case 'autonomy':
      return lowerAutonomy(engine, projectId, action.to);
    case 'provider-consent':
      return engine.providerConsent(projectId, action.provider, false);
  }
}

/** An action on a job asks for the stage the phone saw, when it says: a job that moved on is left alone. */
function stale(deps: RemoteFactoryDeps, projectId: string, action: FactoryRemoteAction): boolean {
  if (action.op !== 'job' || !action.stage) return false;
  const now = stageOf(deps, projectId, action.jobId);
  return now !== undefined && now !== action.stage;
}

async function factoryAction(_client: unknown, projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  const deps = depsFor(projectId);
  if ('error' in deps) return deps;
  return stale(deps, projectId, action) ? MOVED_ON : perform(deps, projectId, action);
}

function getFactoryState(_client: unknown, projectId: string): FactoryStateDto | Bad {
  const deps = depsFor(projectId);
  return 'error' in deps ? deps : toStateDto(deps.engine.state(projectId));
}

allow('get-factory-state', [isId], { run: getFactoryState });
allow('factory-action', [isId, isAction], { run: factoryAction });
// Answered by the Factory tab's own handler (IPC 'ask-factory'): it only proposes, and a proposal runs through factory-action.
allow('ask-factory', [isId, nonBlank(ACTION_LIMITS.question)]);
allowEvent('factory-changed');

export { bindRemoteFactory };
export type { RemoteFactoryDeps };
