// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The readers of the Overview's widgets on the project itself (overview/readers/project.ts, spending.ts), put together from
// what main.ts has. overview-wiring.ts gives them to the hub with the others.
import { weekCost } from '../activity/summary';
import type { ActivityService } from '../activity/service';
import type { ClaudeAccounts } from '../claude-accounts';
import { getAuthMode } from '../codex-auth';
import type { DbModule } from '../main-types';
import { createBilling, type BillingDeps } from '../overview/billing';
import type { ProjectSessions } from '../overview/project-sessions';
import { noteReader, processesReader, schedulesReader, tasksReader } from '../overview/readers/project';
import { sessionsReader } from '../overview/readers/sessions';
import { costReader, quotaReader } from '../overview/readers/spending';
import type { OverviewProject, SourceReaders } from '../overview/reading';
import { schedulePausedReason } from '../project-schedules';
import type { buildProjectsFromCache } from '../session-cache';
import { recentClaudeUsage, recentCodexUsage } from '../usage-cache';

export interface ProjectReadersDeps {
  db: Pick<DbModule, 'getProject'>;
  activity: ActivityService;
  claudeAccounts: ClaudeAccounts;
  /** The environment sessions start with (pty-env.ts). */
  env: BillingDeps['env'];
  harnessEnabled: (cli: string) => boolean;
  /** The lists of sessions, by folder (session-cache.ts). */
  buildProjectsFromCache: typeof buildProjectsFromCache;
}

type Names = 'sessions' | 'note' | 'tasks' | 'schedules' | 'processes' | 'cost' | 'quota';

export function projectReaders(deps: ProjectReadersDeps, { titleOf, isKnown }: ProjectSessions): Pick<SourceReaders, Names> {
  const { db, activity, claudeAccounts: accounts, env, harnessEnabled } = deps;
  const accountOf = ({ id, root }: Pick<OverviewProject, 'id' | 'root'>): string => db.getProject(id)?.claudeConfigDir || accounts.lastUsedIn(root);
  const billingOf = createBilling({ env, accountOf, accounts, codexAuthMode: getAuthMode });
  return {
    sessions: sessionsReader({ listed: () => deps.buildProjectsFromCache().flatMap(({ sessions }) => sessions) }),
    note: noteReader,
    tasks: tasksReader,
    schedules: schedulesReader({ pausedReason: schedulePausedReason, isKnown }),
    processes: processesReader({ titleOf }),
    cost: costReader({ weekCost: (projectId, now) => weekCost(activity, projectId, now), billingOf }),
    quota: quotaReader({ isEnabled: harnessEnabled, billingOf, accountOf, accounts, claudeUsage: recentClaudeUsage, codexUsage: recentCodexUsage }),
  };
}
