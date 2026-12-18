// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a project's software factory: the defaults, and the one place
// that turns whatever was stored (or sent by a page) into a complete, clamped
// FactorySettings. Pure: no I/O.
import { capabilitiesOf } from './capabilities';
import type { FactoryAutonomy, FactoryLevel, FactorySettings, FolderSettings, ModelAlias, ProviderStage, StageProvider } from './types';

const LEVELS: readonly FactoryLevel[] = ['spec', 'pr', 'merge'];
const AUTONOMIES: readonly FactoryAutonomy[] = ['manual', 'assisted', 'pr', 'merge'];
const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const COMMIT_STYLES: readonly FolderSettings['commitStyle'][] = ['conventional', 'free'];
/** The most a dollar cap of one run may be, whatever is stored. */
const MAX_JUDGE_USD = 20;
const MAX_BUILD_USD = 100;
const MODEL_STAGES = ['intake', 'spec', 'build', 'approve'] as const;
export const PROVIDER_STAGES: readonly ProviderStage[] = ['intake', 'spec', 'build', 'review', 'approve'];
const PROVIDERS: readonly StageProvider[] = ['claude', 'codex', 'opencode'];
const CONSENT_PROVIDERS = ['codex', 'opencode'] as const;
/** The longest model name kept (OpenRouter's ids are far shorter). */
const MAX_PROVIDER_MODEL_CHARS = 200;
/** The highest concurrency ceiling a user may set, and the ceiling when none is set. */
const MAX_CONCURRENCY_LIMIT = 32;
export const DEFAULT_MAX_CONCURRENCY = 8;
const MAX_FREE_MEMORY_MB = 1_048_576;
const DEFAULT_RESOURCES = { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 };

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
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
  return Array.isArray(value) ? value.filter((entry): entry is string => isText(entry) && entry !== '') : [...fallback];
}

function filled(value: unknown, fallback: string): string {
  return isText(value) && value.trim() !== '' ? value : fallback;
}

export function defaultFolderSettings(): FolderSettings {
  return {
    checkCommand: '',
    setupCommand: '',
    // '' is automatic: the factory finds the base branch in the repository (origin/HEAD, then the checked out branch).
    baseBranch: '',
    protectedPaths: [
      '.githooks/**',
      '.github/**',
      '.claude/**',
      '.codex/**',
      'local.sh',
      '.*-baseline.json',
      'eslint-suppressions.json',
      'scripts/third-party-extra.js',
      'shared/src/remote-protocol.ts',
      // What judges a branch and what keeps the rules: the builder may not weaken them to pass. The tools' own files are
      // protected at any depth (a monorepo has them in every package), and so are the files that define the check commands
      // the factory finds by itself (make test, pytest, cargo test): a Makefile's test target or a pytest option could be
      // made to pass nothing. The manifests of those ecosystems escalate to a person instead (escalation.ts).
      'scripts/hooks.ts',
      '.cbmignore',
      '**/tsconfig*.json',
      '**/eslint.config.*',
      '**/.eslintrc*',
      '**/vitest.config.*',
      '**/jest.config.*',
      '**/.c8rc.json',
      '**/knip.json',
      '**/.dependency-cruiser.cjs',
      '**/Makefile',
      '**/GNUmakefile',
      '**/makefile',
      '**/pytest.ini',
      '**/tox.ini',
      '**/setup.cfg',
      '**/conftest.py',
      '**/.cargo/**',
    ],
    commitStyle: 'free',
    worktreeGraph: false,
  };
}

/** The paths a job may not change: the built-in ones always apply, and the folder's own list is added to them. */
export function effectiveProtectedPaths(folder: Pick<FolderSettings, 'protectedPaths'>): string[] {
  return [...new Set([...defaultFolderSettings().protectedPaths, ...folder.protectedPaths])];
}

/** What each level of autonomy is for the two settings that follow from it. */
const AUTONOMY_SETTINGS: Record<FactoryAutonomy, { level: FactoryLevel; autopilot: boolean }> = {
  manual: { level: 'spec', autopilot: false },
  assisted: { level: 'pr', autopilot: false },
  pr: { level: 'pr', autopilot: true },
  merge: { level: 'merge', autopilot: true },
};

const AUTONOMY_RANK: Record<FactoryAutonomy, number> = { manual: 0, assisted: 1, pr: 2, merge: 3 };

/** Whether `to` is a step up from `from`. */
export function raisesAutonomy(from: FactoryAutonomy, to: FactoryAutonomy): boolean {
  return AUTONOMY_RANK[to] > AUTONOMY_RANK[from];
}

/** The autonomy that stored settings of before the four levels stand for (`level` and `autopilot` only). */
function autonomyOf(level: FactoryLevel, autopilot: boolean): FactoryAutonomy {
  if (level === 'spec') return 'manual';
  if (level === 'merge') return 'merge';
  return autopilot ? 'pr' : 'assisted';
}

/** The autonomy of a set of settings: the one it names, else the one its level and autopilot stand for. */
export function autonomyOfSettings(settings: Pick<FactorySettings, 'autonomy' | 'level' | 'autopilot'>): FactoryAutonomy {
  return settings.autonomy ?? autonomyOf(settings.level, settings.autopilot);
}

/** The highest the concurrency may be: the setting, or the default while the settings hold none. */
export function maxConcurrencyOf(settings: Pick<FactorySettings, 'maxConcurrency'>): number {
  return settings.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY;
}

/** What the machine must have for a new stage to start beside a running one. */
export function resourceLimits(settings: Pick<FactorySettings, 'resources'>): NonNullable<FactorySettings['resources']> {
  return settings.resources ?? DEFAULT_RESOURCES;
}

/** The consent the autopilot stands on: its own, or the typed consent of merging alone, which implies it. */
export function autopilotConsent(settings: Pick<FactorySettings, 'autopilotConsentAt' | 'mergeConsentAt' | 'autonomy'>): string | undefined {
  return settings.autopilotConsentAt ?? (settings.autonomy === 'merge' ? settings.mergeConsentAt : undefined);
}

/** The defaults; `autonomy` is not set: it follows from `level` and `autopilot`, and `normalizeFactorySettings` writes it. */
export function defaultFactorySettings(): FactorySettings {
  return {
    enabled: false,
    level: 'pr',
    autopilot: false,
    folders: {},
    issueLabel: 'factory',
    trustedBots: [],
    concurrency: 3,
    maxConcurrency: DEFAULT_MAX_CONCURRENCY,
    resources: { ...DEFAULT_RESOURCES },
    gantt: true,
    maxRounds: 3,
    dailyJobs: 5,
    quotaPausePercent: 80,
    runWithoutQuota: false,
    hours: null,
    models: { intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' },
    budgets: { judgeUsd: 2, buildUsd: 10 },
  };
}

function normalizeFolder(raw: unknown): FolderSettings {
  const base = defaultFolderSettings();
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    checkCommand: isText(given.checkCommand) ? given.checkCommand : base.checkCommand,
    setupCommand: isText(given.setupCommand) ? given.setupCommand : base.setupCommand,
    baseBranch: isText(given.baseBranch) ? given.baseBranch.trim() : base.baseBranch,
    protectedPaths: texts(given.protectedPaths, base.protectedPaths),
    commitStyle: pick(given.commitStyle, COMMIT_STYLES, base.commitStyle),
    worktreeGraph: given.worktreeGraph === true,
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
  const valid = (hour: unknown): hour is number => Number.isInteger(hour) && (hour as number) >= 0 && (hour as number) <= 23;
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
    hours: normalizeHours(given.hours),
    models: normalizeModels(given.models, base.models),
    budgets: normalizeBudgets(given.budgets, base.budgets),
  };
}
