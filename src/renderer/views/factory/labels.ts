// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words the Factory tab shows for the engine's values.
import { defaultFactorySettings } from '../../../common/factory/settings';
import type { FactoryAutonomy, FactoryLevel, FactorySettings, FactorySource, FactoryStage, HumanReason, ModelAlias, ProviderStage, StageProvider } from '../../../common/factory/types';

export const STAGE_LABELS: Readonly<Record<FactoryStage, string>> = {
  queued: 'Queued',
  intake: 'Intake',
  'needs-info': 'Needs info',
  spec: 'Spec',
  build: 'Build',
  gate: 'Gate',
  review: 'Review',
  approve: 'Approve',
  merging: 'Merging',
  'pr-ready': 'PR ready',
  'needs-human': 'Needs you',
  merged: 'Merged',
  rejected: 'Rejected',
  stopped: 'Stopped',
};

export const LEVEL_LABELS: Readonly<Record<FactoryLevel, string>> = {
  spec: 'Approve the spec first',
  pr: 'To the pull request',
  merge: 'Merge when approved',
};

export const SOURCE_LABELS: Readonly<Record<FactorySource, string>> = {
  plan: 'Plan',
  todo: 'Todo',
  issue: 'Issue',
};

export const REASON_LABELS: Readonly<Record<HumanReason, string>> = {
  'spec-review': 'Approve the spec',
  blocked: 'The builder is blocked',
  gate: 'The checks still fail',
  rounds: 'Reviews still want changes',
  escalation: 'A decision for you',
  merge: 'The merge failed',
  error: 'A stage failed to run',
  dependency: 'The job it depends on stopped',
  safety: 'Stopped for safety',
};

export interface AutonomyInfo {
  value: FactoryAutonomy;
  /** L0 to L3. */
  code: string;
  name: string;
  /** What the level does: who starts the jobs, where they stop, whether it merges. */
  description: string;
}

/** The four levels of autonomy, from the least to the most. */
export const AUTONOMY_LEVELS: readonly AutonomyInfo[] = [
  { value: 'manual', code: 'L0', name: 'Manual', description: 'You start every job. It writes the spec and stops there, for you to approve it. Nothing is built or merged without you.' },
  { value: 'assisted', code: 'L1', name: 'Assisted', description: 'You start every job. It goes on by itself to the pull request and stops there. Nothing is merged without you.' },
  {
    value: 'pr', code: 'L2', name: 'To the pull request',
    description: 'It also starts marked items, labeled issues and production errors by itself, within the quota and slot limits, and stops at the pull request. Nothing is merged without you.',
  },
  {
    value: 'merge', code: 'L3', name: 'With merge',
    description: 'The full autopilot: it starts work by itself and merges the pull requests its approver lets through, on base branches that require pull requests.',
  },
];

export function autonomyInfo(value: FactoryAutonomy): AutonomyInfo {
  return AUTONOMY_LEVELS.find(level => level.value === value) as AutonomyInfo;
}

/** A level as the combobox and the dialog name it: 'L2 To the pull request'. */
export function autonomyLabel(value: FactoryAutonomy): string {
  const { code, name } = autonomyInfo(value);
  return `${code} ${name}`;
}

export type ModelStage = keyof FactorySettings['models'];

/** What each phase is for, under its model: the same words on hover. */
export const PHASE_HELP: Readonly<Record<ModelStage, string>> = {
  intake: 'Decides whether and how much to build, and may ask you one question.',
  spec: 'Writes what to build and how each part is checked.',
  build: 'Changes the code in its own worktree and commits.',
  approve: 'Reads everything and lets the change through or asks you. The reviewers are also chosen by the risk of the change.',
};

/** The model each phase starts with. */
export const MODEL_DEFAULTS: Readonly<Record<ModelStage, ModelAlias>> = defaultFactorySettings().models;

/** The stages a provider and a model are chosen for, in the order the settings list them; review stands for every reviewer. */
export const PROVIDER_STAGES: readonly ProviderStage[] = ['intake', 'spec', 'build', 'review', 'approve'];

/** What each stage is for, review included (PHASE_HELP is the four stages that have a Claude model of their own). */
export const STAGE_HELP: Readonly<Record<ProviderStage, string>> = {
  ...PHASE_HELP,
  review: 'Reads the change, each reviewer on its own role. The provider chosen here runs every reviewer; each one keeps its Claude model.',
};

export const PROVIDER_LABELS: Readonly<Record<StageProvider, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

/** The providers a stage may be set to, Claude Code first. */
export const PROVIDER_ORDER: readonly StageProvider[] = ['claude', 'codex', 'opencode'];

/** Models Codex takes after -m: there is no list to read, so these are only suggestions and a blank is Codex's own default. */
export const CODEX_SUGGESTIONS: readonly string[] = ['gpt-6-luna', 'gpt-5.5', 'gpt-6.2-sol'];
