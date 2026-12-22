// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a project's software factory: the defaults, and the one place
// that turns whatever was stored (or sent by a page) into a complete, clamped
// FactorySettings. Pure: no I/O.
import { capabilitiesOf } from '../../../shared/src/factory-capabilities';
import {
  AUTONOMY_SETTINGS, DEFAULT_MAX_CONCURRENCY, DEFAULT_RESOURCES, PROVIDER_STAGES, autonomyOf, defaultFactorySettings, defaultFolderSettings,
} from '../../../shared/src/factory-settings';
import { normalizeRules } from '../../../shared/src/factory-rules';
import { builtInProtectedPaths, ownProtectedPaths } from './protected-paths';
import type { FactoryAutonomy, FactoryLevel, FactorySettings, FolderSettings, ModelAlias, ProviderStage, StageProvider } from './types';

// The defaults and the small questions asked of settings are shared with the phone; the engine reads them here, with the rest.
export {
  DEFAULT_MAX_CONCURRENCY, PROVIDER_STAGES, autonomyOfSettings, autopilotConsent, defaultFactorySettings, defaultFolderSettings, raisesAutonomy, resourceLimits,
} from '../../../shared/src/factory-settings';

const LEVELS: readonly FactoryLevel[] = ['spec', 'pr', 'merge'];
const AUTONOMIES: readonly FactoryAutonomy[] = ['manual', 'assisted', 'pr', 'merge'];
const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const COMMIT_STYLES: readonly FolderSettings['commitStyle'][] = ['conventional', 'free'];
/** The most a dollar cap of one run may be, whatever is stored. */
const MAX_JUDGE_USD = 20;
const MAX_BUILD_USD = 100;
const MODEL_STAGES = ['intake', 'spec', 'build', 'approve'] as const;
const PROVIDERS: readonly StageProvider[] = ['claude', 'codex', 'opencode'];
const CONSENT_PROVIDERS = ['codex', 'opencode'] as const;
/** The longest model name kept (OpenRouter's ids are far shorter). */
const MAX_PROVIDER_MODEL_CHARS = 200;
/** The highest concurrency ceiling a user may set. */
const MAX_CONCURRENCY_LIMIT = 32;
const MAX_FREE_MEMORY_MB = 1_048_576;

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
/** An absolute path, POSIX or Windows. */
const isAbsolute = (value: string): boolean => /^(\/|[A-Za-z]:[\\/])/.test(value);
/** A timestamp as `toISOString` writes it. */
const isIso = (value: unknown): value is string => isText(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find(known => known === value) ?? fallback;
}

/** A whole number between `min` and `max`; a value that is not a number is the fallback. */
function whole(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

/** A positive number up to `max`; anything else is the fallback. */
function dollars(value: unknown, max: number, fallback: number): number {
  return typeof value === 'number' && value > 0 ? Math.min(max, value) : fallback;
}

/** A number between `min` and `max` (decimals kept); anything else is the fallback. */
function ranged(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function texts(value: unknown, fallback: readonly string[]): string[] {
  return isList(value) ? value.filter((entry): entry is string => isText(entry) && entry !== '') : [...fallback];
}

function filled(value: unknown, fallback: string): string {
  return isText(value) && value.trim() !== '' ? value : fallback;
}

/** The paths a job may not change in any repository: the built-in ones always apply, and the folder's own list is added to them (the repository's own files: gate.ts). */
export function effectiveProtectedPaths(folder: Pick<FolderSettings, 'protectedPaths'>): string[] {
  return [...new Set([...builtInProtectedPaths(), ...folder.protectedPaths])];
}

function normalizeFolder(raw: unknown): FolderSettings {
  const base = defaultFolderSettings();
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    checkCommand: isText(given.checkCommand) ? given.checkCommand : base.checkCommand,
    setupCommand: isText(given.setupCommand) ? given.setupCommand : base.setupCommand,
    baseBranch: isText(given.baseBranch) ? given.baseBranch.trim() : base.baseBranch,
    protectedPaths: ownProtectedPaths(texts(given.protectedPaths, base.protectedPaths)),
    commitStyle: pick(given.commitStyle, COMMIT_STYLES, base.commitStyle),
    worktreeGraph: given.worktreeGraph === true,
    leaveLockFilesOut: given.leaveLockFilesOut !== false,
    askOnTestRemoval: given.askOnTestRemoval !== false,
    screenshotCommand: isText(given.screenshotCommand) ? given.screenshotCommand : '',
  };
}

function normalizeFolders(raw: unknown): Record<string, FolderSettings> {
  const folders: Record<string, FolderSettings> = {};
  if (!isRecord(raw)) return folders;
  for (const [folder, value] of Object.entries(raw)) {
    if (isAbsolute(folder)) folders[folder] = normalizeFolder(value);
  }
  return folders;
}

function normalizeHours(raw: unknown): FactorySettings['hours'] {
  if (!isRecord(raw)) return null;
  const { from, to } = raw;
  const valid = (hour: unknown): hour is number => typeof hour === 'number' && Number.isInteger(hour) && hour >= 0 && hour <= 23;
  return valid(from) && valid(to) ? { from, to } : null;
}

function normalizeModels(raw: unknown, base: FactorySettings['models']): FactorySettings['models'] {
  const given: Raw = isRecord(raw) ? raw : {};
  const models = { ...base };
  for (const stage of MODEL_STAGES) models[stage] = pick(given[stage], MODELS, base[stage]);
  return models;
}

function normalizeResources(raw: unknown): NonNullable<FactorySettings['resources']> {
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    maxLoadPerCpu: ranged(given.maxLoadPerCpu, [0.1, 4], DEFAULT_RESOURCES.maxLoadPerCpu),
    minFreeMemoryMb: whole(given.minFreeMemoryMb, [0, MAX_FREE_MEMORY_MB], DEFAULT_RESOURCES.minFreeMemoryMb),
  };
}

function normalizeBudgets(raw: unknown, base: FactorySettings['budgets']): FactorySettings['budgets'] {
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    judgeUsd: dollars(given.judgeUsd, MAX_JUDGE_USD, base.judgeUsd),
    buildUsd: dollars(given.buildUsd, MAX_BUILD_USD, base.buildUsd),
  };
}

/** Who runs each stage: only the known providers, and for the build only one that can commit (OpenCode's builder waits for its own spike). */
function normalizeProviders(raw: unknown, offered: boolean): FactorySettings['providers'] {
  if (!isRecord(raw)) return undefined;
  const providers: Partial<Record<ProviderStage, StageProvider>> = {};
  for (const stage of PROVIDER_STAGES) {
    const chosen = PROVIDERS.find((known) => known === raw[stage]);
    if (chosen === undefined || (chosen === 'opencode' && !offered)) continue;
    if (!(stage === 'build' && !capabilitiesOf(chosen).canCommit)) providers[stage] = chosen;
  }
  return Object.keys(providers).length > 0 ? providers : undefined;
}

/** The model of each stage that runs on Codex or OpenCode: a text of up to 200 characters; a model chosen for OpenCode goes with it when it is not offered. */
function normalizeProviderModels(raw: unknown, given: Raw, offered: boolean): FactorySettings['providerModels'] {
  if (!isRecord(raw)) return undefined;
  const chosen = isRecord(given.providers) ? given.providers : {};
  const models: Partial<Record<ProviderStage, string>> = {};
  for (const stage of PROVIDER_STAGES) {
    const model = raw[stage];
    if (!offered && chosen[stage] === 'opencode') continue;
    if (isText(model) && model.trim() !== '' && model.length <= MAX_PROVIDER_MODEL_CHARS) models[stage] = model.trim();
  }
  return Object.keys(models).length > 0 ? models : undefined;
}

/** When the project agreed that its code may go to Codex or OpenCode. */
function normalizeProviderConsents(raw: unknown, offered: boolean): FactorySettings['providerConsents'] {
  if (!isRecord(raw)) return undefined;
  const consents: Partial<Record<'codex' | 'opencode', string>> = {};
  for (const provider of CONSENT_PROVIDERS) {
    const at = raw[provider];
    if (isIso(at) && (provider !== 'opencode' || offered)) consents[provider] = at;
  }
  return Object.keys(consents).length > 0 ? consents : undefined;
}

/**
 * The choice of provider for each stage, as it is stored: a key is set only when it holds something. OpenCode is off unless the
 * project offers it (`opencodeOffered`): with it off, no stage, model or consent of OpenCode is kept.
 */
function normalizeProviderChoice(given: Raw): Partial<FactorySettings> {
  const offered = given.opencodeOffered === true;
  const providers = normalizeProviders(given.providers, offered);
  const providerModels = normalizeProviderModels(given.providerModels, given, offered);
  const providerConsents = normalizeProviderConsents(given.providerConsents, offered);
  return {
    ...(offered ? { opencodeOffered: true } : {}),
    ...(providers === undefined ? {} : { providers }),
    ...(providerModels === undefined ? {} : { providerModels }),
    ...(providerConsents === undefined ? {} : { providerConsents }),
  };
}

/** The pause, and why the engine paused when it says (kept only while the project is paused). */
function normalizePause(given: Raw): Partial<FactorySettings> {
  if (given.paused !== true) return {};
  const why = isText(given.pausedWhy) ? given.pausedWhy.trim().slice(0, 200) : '';
  return why === '' ? { paused: true } : { paused: true, pausedWhy: why };
}

/** What the breaker keeps of its own pause; anything else than its own shape is none. */
function normalizeBreaker(raw: unknown): Pick<FactorySettings, 'breaker'> {
  if (!isRecord(raw) || typeof raw.waitMinutes !== 'number') return {};
  const passed = whole(raw.passed, [0, 99], 0);
  return { breaker: { waitMinutes: whole(raw.waitMinutes, [1, 1440], 60), ...(isIso(raw.until) ? { until: raw.until } : {}), ...(passed > 0 ? { passed } : {}) } };
}

/** The consent timestamps, the default folder, the pause, the last look and the breaker's count: set only when the stored value is valid. */
function normalizeOptionals(given: Raw): Partial<FactorySettings> {
  const optional: Partial<FactorySettings> = {};
  const { enabledAt, mergeConsentAt, unprotectedConsentAt, autopilotConsentAt, defaultFolder, seenAt } = given;
  if (isIso(enabledAt)) optional.enabledAt = enabledAt;
  if (isIso(mergeConsentAt)) optional.mergeConsentAt = mergeConsentAt;
  if (isIso(unprotectedConsentAt)) optional.unprotectedConsentAt = unprotectedConsentAt;
  if (isIso(autopilotConsentAt)) optional.autopilotConsentAt = autopilotConsentAt;
  if (isText(defaultFolder) && isAbsolute(defaultFolder)) optional.defaultFolder = defaultFolder;
  if (isIso(seenAt)) optional.seenAt = seenAt;
  Object.assign(optional, normalizePause(given));
  const failed = whole(given.failedInARow, [0, 99], 0);
  if (failed > 0) optional.failedInARow = failed;
  Object.assign(optional, normalizeBreaker(given.breaker));
  return optional;
}

/** Any JSON value in, a complete FactorySettings out: unknown keys dropped, numbers clamped, the rest from the defaults. */
export function normalizeFactorySettings(raw: unknown): FactorySettings {
  const base = defaultFactorySettings();
  const given: Raw = isRecord(raw) ? raw : {};
  const level = pick(given.level, LEVELS, base.level);
  const autonomy = pick(given.autonomy, AUTONOMIES, autonomyOf(level, given.autopilot === true));
  const maxConcurrency = whole(given.maxConcurrency, [1, MAX_CONCURRENCY_LIMIT], DEFAULT_MAX_CONCURRENCY);
  return {
    ...normalizeOptionals(given),
    ...normalizeProviderChoice(given),
    enabled: given.enabled === true,
    autonomy,
    ...AUTONOMY_SETTINGS[autonomy],
    folders: normalizeFolders(given.folders),
    issueLabel: filled(given.issueLabel, base.issueLabel),
    trustedBots: texts(given.trustedBots, base.trustedBots),
    concurrency: whole(given.concurrency, [1, maxConcurrency], Math.min(base.concurrency, maxConcurrency)),
    maxConcurrency,
    resources: normalizeResources(given.resources),
    gantt: given.gantt !== false,
    maxRounds: whole(given.maxRounds, [1, 5], base.maxRounds),
    dailyJobs: whole(given.dailyJobs, [1, 50], base.dailyJobs),
    quotaPausePercent: whole(given.quotaPausePercent, [10, 100], base.quotaPausePercent),
    runWithoutQuota: given.runWithoutQuota === true,
    rules: normalizeRules(given.rules),
    hours: normalizeHours(given.hours),
    models: normalizeModels(given.models, base.models),
    budgets: normalizeBudgets(given.budgets, base.budgets),
  };
}
