// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may send to the factory, checked field by field before the engine hears of it: the ops of factory-action
// and the patch of the settings it may save. A phone does what the Factory tab does, with the same limits (the sizes are
// ACTION_LIMITS, shared with the tab's handler and with Ask the factory), and an op or a field that is not listed here is
// refused: the engine fits the numbers and keeps every rule of its own (the typed name, the protected base).
import { RULE_NUMBERS, RULE_SWITCHES } from '../../shared/src/factory-rules';
import type { Check } from './remote-api';
import { arrayOf, fields, isBool, isInt, isPlainObject, isString, isText, oneOf, optional } from './remote-checks';
import { ACTION_LIMITS } from '../common/factory/action-limits';

const STAGES = ['queued', 'intake', 'needs-info', 'spec', 'build', 'gate', 'review', 'approve', 'merging', 'pr-ready', 'needs-human', 'merged', 'rejected', 'stopped'];
const LEVELS = ['spec', 'pr', 'merge'];
const AUTONOMIES = ['manual', 'assisted', 'pr', 'merge'];
const CONSENTS = ['enable', 'autopilot', 'merge', 'unprotected'];
const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
const PROVIDERS = ['claude', 'codex', 'opencode'];
const PROVIDER_STAGES = ['intake', 'spec', 'build', 'review', 'approve'];
/** The most the settings hold of a list, and of the folders. */
const MAX_FOLDERS = 50;
const MAX_LIST = 200;
/** A number a form sends is any finite one: the engine fits it to the limits and says what it changed. */
const MAX_NUMBER = 1e9;
/** The most of a job's file one answer carries; a log is read by its tail. */
const MAX_FILE_CHARS = 1_000_000;

const isId = isString(200);
const isKey = isString(ACTION_LIMITS.key);
const nonBlank =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.trim() !== '' && v.length <= max;

/** The id of a job as the engine writes it (`<seq>-<slug>`): no other character can leave the job's folder. */
const isJobId: Check = (v) => typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9_-]+$/.test(v);

const FOLDER_PATTERN = /^[a-z0-9-]+$/;
const FILE_PATTERN = /^[a-z0-9-]+\.(md|log|patch|json)$/;

/** The name of a file of a job, as job-files.ts accepts it: one folder deep at most (`round-1/checks.md`); '' asks for the names only. */
const isJobFileName: Check = (v) => {
  if (typeof v !== 'string' || v.length > 200) return false;
  if (v === '') return true;
  const parts = v.split('/');
  const file = String(parts.pop()); // a split text has one part at least
  return parts.length <= 1 && parts.every((part) => FOLDER_PATTERN.test(part)) && FILE_PATTERN.test(file);
};

const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_NUMBER;

/** A check that picks the one of `checks` named by the value's `op`; an op not in the list is refused. */
const byOp =
  (checks: Map<string, Check>): Check =>
  (v) =>
    isPlainObject(v) && typeof v.op === 'string' && checks.get(v.op)?.(v) === true;

const noArguments = (op: string): Check => fields({ op: oneOf(op) }, ['op']);

const isJobAction = byOp(
  new Map<string, Check>([
    ['answer', fields({ op: oneOf('answer'), text: nonBlank(ACTION_LIMITS.text) }, ['op', 'text'])],
    ['feedback', fields({ op: oneOf('feedback'), text: nonBlank(ACTION_LIMITS.text) }, ['op', 'text'])],
    ['reject', fields({ op: oneOf('reject'), reason: isText(ACTION_LIMITS.reason) }, ['op', 'reason'])],
    ['approve-spec', noArguments('approve-spec')],
    ['retry', noArguments('retry')],
    ['stop', noArguments('stop')],
  ]),
);

/** The OpenRouter key: a text, or null to forget it. */
const isSecretOrNull: Check = (v) => v === null || nonBlank(ACTION_LIMITS.secret)(v);

// Every op of the Factory tab but `open-session` (the builder's session is read on the phone, among the sessions): an op that is not here is refused.
const isAction = byOp(
  new Map<string, Check>([
    ['job', fields({ op: oneOf('job'), jobId: isId, action: isJobAction, stage: optional(oneOf(...STAGES)) }, ['op', 'jobId', 'action'])],
    ['pause', fields({ op: oneOf('pause'), on: isBool }, ['op', 'on'])],
    ['stop-all', noArguments('stop-all')],
    ['mark', fields({ op: oneOf('mark'), key: isKey, on: isBool }, ['op', 'key', 'on'])],
    ['autonomy', fields({ op: oneOf('autonomy'), from: optional(oneOf(...AUTONOMIES)), to: oneOf(...AUTONOMIES), typed: optional(isText(ACTION_LIMITS.typed)), runNow: optional(isBool) }, ['op', 'to'])],
    ['enqueue', fields({ op: oneOf('enqueue'), keys: arrayOf(isKey, ACTION_LIMITS.keys), level: optional(oneOf(...LEVELS)), folder: optional(isString(ACTION_LIMITS.path)) }, ['op', 'keys'])],
    ['consent', fields({ op: oneOf('consent'), what: oneOf(...CONSENTS), typed: optional(isText(ACTION_LIMITS.typed)) }, ['op', 'what'])],
    ['revoke', fields({ op: oneOf('revoke'), what: oneOf(...CONSENTS) }, ['op', 'what'])],
    ['provider-consent', fields({ op: oneOf('provider-consent'), provider: oneOf('codex', 'opencode'), on: isBool }, ['op', 'provider', 'on'])],
    ['opencode-offered', fields({ op: oneOf('opencode-offered'), on: isBool }, ['op', 'on'])],
    ['provider-key', fields({ op: oneOf('provider-key'), provider: oneOf('openrouter'), key: isSecretOrNull }, ['op', 'provider', 'key'])],
    ['trust-bot', fields({ op: oneOf('trust-bot'), login: isString(ACTION_LIMITS.login) }, ['op', 'login'])],
    ['seen', noArguments('seen')],
  ]),
);

/** An object whose keys are the stages of the provider choice, each value passing `check`. */
const perStage = (check: Check): Check => fields(Object.fromEntries(PROVIDER_STAGES.map((stage) => [stage, check])));

const isFolderSettings: Check = fields({
  checkCommand: isText(ACTION_LIMITS.text),
  setupCommand: isText(ACTION_LIMITS.text),
  baseBranch: isText(ACTION_LIMITS.key),
  protectedPaths: arrayOf(isText(ACTION_LIMITS.key), MAX_LIST),
  commitStyle: oneOf('conventional', 'free'),
  worktreeGraph: isBool,
  leaveLockFilesOut: isBool,
  askOnTestRemoval: isBool,
  screenshotCommand: isText(ACTION_LIMITS.text),
});

/** The folders of the settings: absolute paths of the computer (the engine drops any other), each with its settings. */
const isFolders: Check = (v) => isPlainObject(v) && Object.keys(v).length <= MAX_FOLDERS && Object.entries(v).every(([folder, settings]) => isString(ACTION_LIMITS.path)(folder) && isFolderSettings(settings));

/**
 * The patch of the settings a phone may save: the fields of the Factory tab's form. Never a consent (`enabledAt`, `mergeConsentAt`...),
 * the pause or the level of autonomy: those have ops of their own, which the engine guards.
 */
const isSettingsPatch: Check = fields({
  defaultFolder: isText(ACTION_LIMITS.path),
  folders: isFolders,
  issueLabel: isText(ACTION_LIMITS.login),
  trustedBots: arrayOf(isString(ACTION_LIMITS.login), MAX_LIST),
  concurrency: isNumber,
  maxConcurrency: isNumber,
  resources: fields({ maxLoadPerCpu: isNumber, minFreeMemoryMb: isNumber }),
  gantt: isBool,
  maxRounds: isNumber,
  dailyJobs: isNumber,
  quotaPausePercent: isNumber,
  runWithoutQuota: isBool,
  hours: optional(fields({ from: isNumber, to: isNumber }, ['from', 'to'])),
  models: fields({ intake: oneOf(...MODELS), spec: oneOf(...MODELS), build: oneOf(...MODELS), approve: oneOf(...MODELS) }),
  providers: perStage(oneOf(...PROVIDERS)),
  providerModels: perStage(isText(200)),
  budgets: fields({ judgeUsd: isNumber, buildUsd: isNumber }),
  rules: fields(Object.fromEntries([...RULE_NUMBERS.map(({ key }) => [key, isNumber] as const), ...RULE_SWITCHES.map(({ key }) => [key, isBool] as const)])),
});

/** How a job file is read: nothing, or the last `tail` characters. */
const isFileOptions: Check = fields({ tail: isInt(1, MAX_FILE_CHARS) });

export { MAX_FILE_CHARS, isAction, isFileOptions, isId, isJobFileName, isJobId, isSettingsPatch, nonBlank };
