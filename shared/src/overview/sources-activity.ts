// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-activity.ts — what the source of the project's activity gives (sources.ts): the numbers of the Activity tab over
// its last 30 days, and the costs of the last 8 weeks. Every widget of the activity reads this one answer.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ActivityCommand, ActivityProgress, ActivityReview, ActivitySignal, ActivityTool, ActivityTotals } from '../activity-types';
import type { CostPart } from './cost';

/** A week, by its Monday (YYYY-MM-DD), and what each CLI cost in it: nothing for one with no costs. */
type CostWeek = { week: string; parts: CostPart[] };

/** What a model cost with one CLI: the same model may be paid for in two ways. */
type ModelCost = CostPart & { model: string };

type SessionCost = CostPart & { sessionId: string; title: string };

type ActivityCosts = {
  /** The last 8, this one the last. */
  weeks: CostWeek[];
  /** The one that cost the most first, over the last 30 days. */
  models: ModelCost[];
  /** The one that cost the most first, over the last 30 days: some of `total`. */
  sessions: SessionCost[];
  total: number;
};

type ActivitySource = {
  /** How much of the transcripts of before was read; null when all of it was. */
  progress: ActivityProgress | null;
  totals: ActivityTotals;
  /** The most used first. */
  tools: Pick<ActivityTool, 'tool' | 'count' | 'errors'>[];
  /** Those run more than once, the most frequent first. */
  commands: ActivityCommand[];
  /** In the order of the Activity tab. Null, as `reviews`, when the project has the review of the harness off. */
  signals: Omit<ActivitySignal, 'actions'>[] | null;
  /** The newest first. */
  reviews: ActivityReview[] | null;
  /** Null when the project does not count tokens and costs. */
  costs: ActivityCosts | null;
};

export type { ActivityCosts, ActivitySource, CostWeek, ModelCost, SessionCost };
