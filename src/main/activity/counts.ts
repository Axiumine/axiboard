// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the widgets of the Overview count of the activity, in one go: the questions the Activity tab asks, and the costs by
// week, by model and by session. With hundreds of thousands of actions they take a second or two together, so the indexing
// worker asks them (maintenance/jobs.ts), and summary.ts puts beside them what the main process knows.
import type Database from 'better-sqlite3';
import type { ActivityCommand, ActivitySignal, ActivityTool, ActivityTotals } from '../../../shared/src/activity-types';
import { CostQueries, type CliModel, type CliSession, type CliWeek } from './cost-queries';
import { ActivityQueries, TOP_COMMANDS } from './queries';
import { TOLD_FIRST } from './signal-kinds';
import { createSignals } from './signals';

/** The times are ISO; `cost`, `review` and `output` are what the project has on. */
export interface CountAsk {
  sessionIds: string[];
  /** What is counted but the weeks is from here on. */
  since: string;
  /** Where the first of the weeks begins. */
  firstWeek: string;
  cost: boolean;
  review: boolean;
  output: boolean;
}

export interface ActivityCounts {
  totals: ActivityTotals;
  tools: ActivityTool[];
  commands: ActivityCommand[];
  /** Those of the Activity tab, in its order. */
  signals: ActivitySignal[];
  weeks: CliWeek[];
  models: CliModel[];
  /** The ones that cost the most, some of `total`. */
  costly: { sessions: CliSession[]; total: number };
}

/** How many of the sessions that cost the most are listed. */
const COSTLY = 30;

export const NOTHING_COUNTED: ActivityCounts = {
  totals: { sessions: 0, actions: 0, errors: 0, agents: 0 },
  tools: [],
  commands: [],
  signals: [],
  weeks: [],
  models: [],
  costly: { sessions: [], total: 0 },
};

export function countActivity(db: Database.Database, { sessionIds, since, firstWeek, cost, review, output }: CountAsk): ActivityCounts {
  const queries = new ActivityQueries(db);
  const costs = new CostQueries(db);
  const range = { sessionIds, since };
  const find = createSignals(db);
  const { weeks, models, costly } = NOTHING_COUNTED;
  return {
    totals: queries.totals(range),
    tools: queries.tools(range),
    commands: queries.commands(range, TOP_COMMANDS),
    signals: review ? [...find(range, TOLD_FIRST), ...(output ? find(range, ['large-output']) : [])] : [],
    ...(cost ? { weeks: costs.weeks({ sessionIds, since: firstWeek }), models: costs.models(range), costly: costs.sessions(range, COSTLY) } : { weeks, models, costly }),
  };
}
