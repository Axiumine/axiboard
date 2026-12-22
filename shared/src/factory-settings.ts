// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings of a project's software factory start from, and the small questions asked of them (the level of autonomy,
// the highest concurrency, the machine room): the desktop's engine and Factory tab, and the phone's, read the same ones.
// Turning whatever was stored into complete settings (normalizeFactorySettings) is the engine's, in src/common/factory/settings.ts.
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { defaultRules } from './factory-rules';
import type { FactoryAutonomy, FactoryLevel, FactorySettings, FolderSettings, ProviderStage } from './factory-types';

/** The stages a provider and a model are chosen for, in the order the settings list them; review stands for every reviewer. */
const PROVIDER_STAGES: readonly ProviderStage[] = ['intake', 'spec', 'build', 'review', 'approve'];
/** The highest concurrency ceiling the engine accepts for a project when none is set. */
const DEFAULT_MAX_CONCURRENCY = 8;
const DEFAULT_RESOURCES = { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 };

function defaultFolderSettings(): FolderSettings {
  return {
    checkCommand: '',
    setupCommand: '',
    // '' is automatic: the factory finds the base branch in the repository (origin/HEAD, then the checked out branch).
    baseBranch: '',
    // The user's own paths: the built-in ones are not copied here (protected-paths.ts).
    protectedPaths: [],
    commitStyle: 'free',
    worktreeGraph: false,
  };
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
function raisesAutonomy(from: FactoryAutonomy, to: FactoryAutonomy): boolean {
  return AUTONOMY_RANK[to] > AUTONOMY_RANK[from];
}

/** The autonomy that stored settings of before the four levels stand for (`level` and `autopilot` only). */
function autonomyOf(level: FactoryLevel, autopilot: boolean): FactoryAutonomy {
  if (level === 'spec') return 'manual';
  if (level === 'merge') return 'merge';
  return autopilot ? 'pr' : 'assisted';
}

/** The autonomy of a set of settings: the one it names, else the one its level and autopilot stand for. */
function autonomyOfSettings(settings: Pick<FactorySettings, 'autonomy' | 'level' | 'autopilot'>): FactoryAutonomy {
  return settings.autonomy ?? autonomyOf(settings.level, settings.autopilot);
}

/** The highest the concurrency may be: the setting, or the default while the settings hold none. */
function maxConcurrencyOf(settings: Pick<FactorySettings, 'maxConcurrency'>): number {
  return settings.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY;
}

/** What the machine must have for a new stage to start beside a running one. */
function resourceLimits(settings: Pick<FactorySettings, 'resources'>): NonNullable<FactorySettings['resources']> {
  return settings.resources ?? DEFAULT_RESOURCES;
}

/** The consent the autopilot stands on: its own, or the typed consent of merging alone, which implies it. */
function autopilotConsent(settings: Pick<FactorySettings, 'autopilotConsentAt' | 'mergeConsentAt' | 'autonomy'>): string | undefined {
  return settings.autopilotConsentAt ?? (settings.autonomy === 'merge' ? settings.mergeConsentAt : undefined);
}

/** The defaults; `autonomy` is not set: it follows from `level` and `autopilot`, and `normalizeFactorySettings` writes it. */
function defaultFactorySettings(): FactorySettings {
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
    rules: defaultRules(),
  };
}


export {
  AUTONOMY_SETTINGS, DEFAULT_MAX_CONCURRENCY, DEFAULT_RESOURCES, PROVIDER_STAGES, autonomyOf, autonomyOfSettings, autopilotConsent, defaultFactorySettings,
  defaultFolderSettings, maxConcurrencyOf, raisesAutonomy, resourceLimits,
};
