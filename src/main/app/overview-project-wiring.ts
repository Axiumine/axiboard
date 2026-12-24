// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The readers of the Overview's widgets on the project itself (overview/readers/project.ts, spending.ts), put together from
// what main.ts has. overview-wiring.ts gives them to the hub with the others.
import { weekCost } from '../activity/summary';
import type { ActivityService } from '../activity/service';
import type { ProjectSessions } from '../overview/project-sessions';
import { noteReader, processesReader, schedulesReader, tasksReader } from '../overview/readers/project';
import { costReader, quotaReader } from '../overview/readers/spending';
import type { SourceReaders } from '../overview/reading';
import { schedulePausedReason } from '../project-schedules';
import { recentClaudeUsage, recentCodexUsage } from '../usage-cache';
import { projectBilling, type ProjectBillingDeps } from './overview-billing';

export interface ProjectReadersDeps extends ProjectBillingDeps {
  activity: ActivityService;
  harnessEnabled: (cli: string) => boolean;
}

type Names = 'note' | 'tasks' | 'schedules' | 'processes' | 'cost' | 'quota';

export function projectReaders(deps: ProjectReadersDeps, { titleOf, isKnown }: ProjectSessions): Pick<SourceReaders, Names> {
  const { activity, claudeAccounts: accounts, harnessEnabled } = deps;
  const { accountOf, billingOf } = projectBilling(deps);
  return {
    note: noteReader,
    tasks: tasksReader,
    schedules: schedulesReader({ pausedReason: schedulePausedReason, isKnown }),
    processes: processesReader({ titleOf }),
    cost: costReader({ weekCost: (projectId, now) => weekCost(activity, projectId, now), billingOf }),
    quota: quotaReader({ isEnabled: harnessEnabled, billingOf, accountOf, accounts, claudeUsage: recentClaudeUsage, codexUsage: recentCodexUsage }),
  };
}
