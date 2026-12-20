// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words a person reads for each stage: the Factory tab shows them, and the judge of Ask the factory answers in them.
import type { FactoryStage } from './factory-types';

const STAGE_LABELS: Readonly<Record<FactoryStage, string>> = {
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

export { STAGE_LABELS };
