// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a project's software factory: the defaults, and the one place
// that turns whatever was stored (or sent by a page) into a complete, clamped
// FactorySettings. Pure: no I/O.
import type { FactoryLevel, FactorySettings, FolderSettings, ModelAlias } from './types';

const LEVELS: readonly FactoryLevel[] = ['spec', 'pr', 'merge'];
const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const COMMIT_STYLES: readonly FolderSettings['commitStyle'][] = ['conventional', 'free'];
/** The most a dollar cap of one run may be, whatever is stored. */
const MAX_JUDGE_USD = 20;
const MAX_BUILD_USD = 100;
const MODEL_STAGES = ['intake', 'spec', 'build', 'approve'] as const;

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
    baseBranch: 'main',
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
      // What judges a branch and what keeps the rules: the builder may not weaken them to pass.
      'scripts/hooks.ts',
      '.cbmignore',
      'tsconfig*.json',
      'eslint.config.*',
      '.eslintrc*',
      'vitest.config.*',
      'jest.config.*',
      '.c8rc.json',
      'knip.json',
      '.dependency-cruiser.cjs',
    ],
    commitStyle: 'free',
  };
}

/** The paths a job may not change: the built-in ones always apply, and the folder's own list is added to them. */
export function effectiveProtectedPaths(folder: Pick<FolderSettings, 'protectedPaths'>): string[] {
  return [...new Set([...defaultFolderSettings().protectedPaths, ...folder.protectedPaths])];
}

export function defaultFactorySettings(): FactorySettings {
  return {
    enabled: false,
    level: 'pr',
    autopilot: false,
    folders: {},
    issueLabel: 'factory',
    trustedBots: [],
    concurrency: 1,
    maxRounds: 3,
    dailyJobs: 5,
    quotaPausePercent: 80,
    runWithoutQuota: false,
    hours: null,
    models: { intake: 'opus', spec: 'opus', build: 'opus', approve: 'opus' },
    budgets: { judgeUsd: 2, buildUsd: 10 },
  };
}

function normalizeFolder(raw: unknown): FolderSettings {
  const base = defaultFolderSettings();
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    checkCommand: isText(given.checkCommand) ? given.checkCommand : base.checkCommand,
    setupCommand: isText(given.setupCommand) ? given.setupCommand : base.setupCommand,
    baseBranch: filled(given.baseBranch, base.baseBranch),
    protectedPaths: texts(given.protectedPaths, base.protectedPaths),
    commitStyle: pick(given.commitStyle, COMMIT_STYLES, base.commitStyle),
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

function normalizeBudgets(raw: unknown, base: FactorySettings['budgets']): FactorySettings['budgets'] {
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    judgeUsd: dollars(given.judgeUsd, MAX_JUDGE_USD, base.judgeUsd),
    buildUsd: dollars(given.buildUsd, MAX_BUILD_USD, base.buildUsd),
  };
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
  if (given.paused === true) optional.paused = true;
  const failed = whole(given.failedInARow, [0, 99], 0);
  if (failed > 0) optional.failedInARow = failed;
  return optional;
}

/** Any JSON value in, a complete FactorySettings out: unknown keys dropped, numbers clamped, the rest from the defaults. */
export function normalizeFactorySettings(raw: unknown): FactorySettings {
  const base = defaultFactorySettings();
  const given: Raw = isRecord(raw) ? raw : {};
  return {
    ...normalizeOptionals(given),
    enabled: given.enabled === true,
    level: pick(given.level, LEVELS, base.level),
    autopilot: given.autopilot === true,
    folders: normalizeFolders(given.folders),
    issueLabel: filled(given.issueLabel, base.issueLabel),
    trustedBots: texts(given.trustedBots, base.trustedBots),
    concurrency: whole(given.concurrency, [1, 3], base.concurrency),
    maxRounds: whole(given.maxRounds, [1, 5], base.maxRounds),
    dailyJobs: whole(given.dailyJobs, [1, 50], base.dailyJobs),
    quotaPausePercent: whole(given.quotaPausePercent, [10, 100], base.quotaPausePercent),
    runWithoutQuota: given.runWithoutQuota === true,
    hours: normalizeHours(given.hours),
    models: normalizeModels(given.models, base.models),
    budgets: normalizeBudgets(given.budgets, base.budgets),
  };
}
