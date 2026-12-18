// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words the Factory tab shows for the engine's values.
import type { FactoryLevel, FactorySource, FactoryStage, HumanReason } from '../../../common/factory/types';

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
