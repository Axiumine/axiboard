// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents did in the project, for every widget of the Activity tab: one read, counted as that tab counts, with how
// each CLI is paid for beside what it cost.
import { ACTIVITY_OFF, TURN_ON } from '../../../../shared/src/overview/activity-off';
import type { ActivityCosts, ActivitySource } from '../../../../shared/src/overview/sources-activity';
import type { ActivitySummary } from '../../activity/summary';
import { withBilling, type BilledCli, type BillingOf } from '../billing';
import type { SourceReader } from '../reading';

export interface ActivityDeps {
  /** Null when the project keeps no index of its actions. */
  summary: (projectId: string, now: Date) => Promise<ActivitySummary | null>;
  billingOf: BillingOf;
}

/** While a session works it changes every few seconds, and the thread that counts has the sessions to index. */
const REST_MS = 15_000;
/** The titles of the sessions change without an event of theirs, and the last 30 days begin later all the time. */
const KEPT_MS = 10 * 60_000;

async function costsOf({ weeks, models, sessions, total }: NonNullable<ActivitySummary['costs']>, billingOf: (cli: BilledCli) => ReturnType<BillingOf>): Promise<ActivityCosts> {
  return {
    weeks: await Promise.all(weeks.map(async ({ week, costs }) => ({ week, parts: await withBilling(costs, billingOf) }))),
    models: await withBilling(models, billingOf),
    sessions: await withBilling(sessions, billingOf),
    total,
  };
}

/** Each CLI is asked about once, whatever it cost. */
function askedOnce(billingOf: (cli: BilledCli) => ReturnType<BillingOf>): (cli: BilledCli) => ReturnType<BillingOf> {
  const asked = new Map<BilledCli, ReturnType<BillingOf>>();
  return (cli) => {
    const billing = asked.get(cli) ?? billingOf(cli);
    asked.set(cli, billing);
    return billing;
  };
}

export function activityReader({ summary, billingOf }: ActivityDeps): SourceReader<ActivitySource, 'heavy'> {
  return {
    kind: 'heavy',
    isElsewhere: true,
    maxAge: KEPT_MS,
    rest: REST_MS,
    // The todos of a review are in the plan.
    events: ['activity-changed', 'project-plan-changed', 'claude-accounts-changed'],
    async read(project, { now }) {
      const found = await summary(project.id, new Date(now()));
      if (!found) return { off: ACTIVITY_OFF.index, act: TURN_ON };
      const { progress, totals, tools, commands, signals, reviews, costs } = found;
      return {
        value: {
          progress,
          totals,
          commands,
          reviews,
          tools: tools.map(({ tool, count, errors }) => ({ tool, count, errors })),
          signals: signals && signals.map(({ kind, subject, count, sessions, errors }) => ({ kind, subject, count, sessions, errors })),
          costs:
            costs &&
            (await costsOf(
              costs,
              askedOnce((cli) => billingOf(cli, project)),
            )),
        },
      };
    },
  };
}
