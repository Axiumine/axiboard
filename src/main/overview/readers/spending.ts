// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project spends: what its sessions cost this week, with how each CLI is paid for, and how much is used of the
// plans that pay for them.
import { ACTIVITY_OFF, TURN_ON } from '../../../../shared/src/overview/activity-off';
import type { CostSource, QuotaPart, QuotaSource, QuotaWindow } from '../../../../shared/src/overview/sources-project';
import { messageOf } from '../../../common/unknown-values';
import type { WeekCostAnswer } from '../../activity/summary';
import { withBilling, type BillingOf } from '../billing';
import { claudeWindows, codexWindows, planAnswer } from '../plan-quota';
import { SourceError, type Answered, type OverviewProject, type SourceReader } from '../reading';

export interface CostDeps {
  weekCost: (projectId: string, now: Date) => WeekCostAnswer;
  billingOf: BillingOf;
}

/** No event says when it grows: while a session works it would be one every few seconds. The apps ask again at their pace. */
export function costReader({ weekCost, billingOf }: CostDeps): SourceReader<CostSource, 'heavy'> {
  return {
    kind: 'heavy',
    events: ['claude-accounts-changed'],
    async read(project, { now }) {
      const week = weekCost(project.id, new Date(now()));
      // Both are turned on in the project's settings; without the index there is no Activity tab.
      if ('off' in week) return { off: ACTIVITY_OFF[week.off], act: TURN_ON };
      const parts = await withBilling(week.costs, (cli) => billingOf(cli, project));
      return { value: { parts, ...(week.isPartial && { isPartial: true }) } };
    },
  };
}

export interface QuotaDeps {
  /** Whether the CLI is switched on in the settings. */
  isEnabled: (cli: string) => boolean;
  billingOf: BillingOf;
  accountOf: (project: OverviewProject) => string;
  accounts: { ids: () => string[]; label: (account: string) => string; configDir: (account: string) => string | null };
  /** What the endpoints said last, asked again only when nobody did for a while (usage-cache.ts). */
  claudeUsage: (configDir: string | null) => Promise<unknown>;
  codexUsage: () => Promise<unknown>;
}

/** As long as the status bar waits between two questions. */
const QUOTA_MS = 5 * 60_000;

interface Plan {
  cli: QuotaPart['cli'];
  name: string;
  ask: () => Promise<unknown>;
  windowsIn: (answer: unknown) => QuotaWindow[];
}

async function readPlan({ cli, name, ask, windowsIn }: Plan, now: number): Promise<{ part: QuotaPart; failure?: SourceError }> {
  try {
    return { part: { cli, windows: windowsIn(planAnswer(name, await ask(), now)) } };
  } catch (error) {
    const failure = error instanceof SourceError ? error : new SourceError(`${name}: ${messageOf(error)}`);
    return { part: { cli, windows: [], failed: failure.message }, failure };
  }
}

/** Only the plans that pay for the project: with a key there is nothing that runs out. */
export function quotaReader(deps: QuotaDeps): SourceReader<QuotaSource, 'network'> {
  const { isEnabled, billingOf, accountOf, accounts, claudeUsage, codexUsage } = deps;

  async function plansOf(project: OverviewProject, account: string): Promise<Plan[]> {
    const plans: Plan[] = [
      { cli: 'claude', name: 'Claude Code', ask: () => claudeUsage(accounts.configDir(account)), windowsIn: claudeWindows },
      { cli: 'codex', name: 'Codex', ask: codexUsage, windowsIn: codexWindows },
    ];
    const billings = await Promise.all(plans.map(({ cli }) => billingOf(cli, project)));
    return plans.filter(({ cli }, index) => isEnabled(cli) && billings[index] === 'plan');
  }

  return {
    kind: 'network',
    maxAge: QUOTA_MS,
    events: ['harnesses-changed', 'claude-accounts-changed'],
    async read(project, { now }): Promise<Answered<QuotaSource>> {
      const account = accountOf(project);
      const read = await Promise.all((await plansOf(project, account)).map((plan) => readPlan(plan, now())));
      const failures = read.flatMap(({ failure }) => failure ?? []);
      // None answered: that is the source that cannot be read, and what it said before stays on screen with its time.
      const first = failures.at(0);
      if (first && failures.length === read.length) throw first;
      const isNamed = accounts.ids().length > 1 && read.some(({ part }) => part.cli === 'claude');
      return { value: { account: isNamed ? accounts.label(account) : null, parts: read.map(({ part }) => part) }, ...(failures.length > 0 && { failures }) };
    },
  };
}
