// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of manage-tools.ts: read_axiboard, one part or more at a
// time, search_sessions and the changes of change-control.ts; schedule_task, which session-control-tools.ts
// describes; and the three that look into what the agents did.

import type { Caller } from '../session-control-read';
import { ActivityTools } from './activity-tools';
import { createChangeControl, type ChangeControlDeps } from './change-control';
import { AppParts, type AppPartsDeps } from './app-parts';
import type { ManageSources, ScheduleStore } from './manage-types';
import { PARTS, type Part } from './manage-tools';
import { createOpenInApp, type OpenInAppDeps } from './open-in-app';
import { createScheduleTask, type ScheduleTaskDeps } from './schedule-task';
import { SessionParts, type SessionPartsDeps } from './session-parts';
import { SessionSearch } from './session-search';

interface ManageControlDeps extends SessionPartsDeps, Omit<AppPartsDeps, 'named' | 'projects'>, Omit<ScheduleTaskDeps, 'projects'>,
  Omit<ChangeControlDeps, 'projects' | 'app' | 'reads' | 'db'>, Omit<OpenInAppDeps, 'projects' | 'app' | 'reads' | 'scope'> {
  db: SessionPartsDeps['db'] & ChangeControlDeps['db'];
  projects: SessionPartsDeps['projects'] & AppPartsDeps['projects'] & ScheduleStore & ChangeControlDeps['projects'] & OpenInAppDeps['projects'];
  reads: SessionPartsDeps['reads'] & ChangeControlDeps['reads'] & OpenInAppDeps['reads'];
  app: ManageSources;
  squadOf: (callerId: string) => string[];
  refuse: (message: string) => never;
  log: { error: (...args: unknown[]) => void };
}

const UNREADABLE = { problem: 'Axiboard could not read this now.' };
const USUAL: Part[] = ['me', 'overview'];

export function createManageControl(deps: ManageControlDeps) {
  const sessions = new SessionParts(deps);
  const app = new AppParts({ ...deps, named: (caller, id) => sessions.named(caller, id) });
  const search = new SessionSearch({ ...deps, findText: query => deps.app.findText(query) });
  const activity = new ActivityTools({ ...deps, activity: () => deps.app.activity() });
  const read: Record<Part, (caller: Caller) => unknown> = {
    me: caller => sessions.me(caller),
    screen: caller => sessions.screen(caller),
    overview: () => sessions.overview(),
    waiting: caller => sessions.waiting(caller),
    notifications: caller => app.notifications(caller),
    resources: caller => app.resources(caller),
    quota: caller => app.quota(caller),
    clis: () => app.clis(),
    schedules: caller => app.schedules(caller),
  };

  /** One part that fails says so, and does not take the others with it. */
  async function readPart(part: Part, caller: Caller): Promise<[Part, unknown]> {
    try {
      return [part, await read[part](caller)];
    } catch (err) {
      deps.log.error(`[session-control] could not read "${part}"`, err);
      return [part, UNREADABLE];
    }
  }

  // The tools by name, as session-control.ts runs them.
  return {
    read_axiboard: async (caller: Caller, { parts = USUAL }: { parts?: Part[] }) => Object.fromEntries(
      await Promise.all(PARTS.filter(part => parts.includes(part)).map(part => readPart(part, caller))),
    ),
    search_sessions: (caller: Caller, args: Parameters<SessionSearch['search']>[1]) => search.search(caller, args),
    schedule_task: createScheduleTask(deps),
    ...createChangeControl(deps),
    open_in_axiboard: createOpenInApp(deps),
    search_actions: (caller: Caller, args: Parameters<ActivityTools['search']>[1]) => activity.search(caller, args),
    read_activity: (caller: Caller, args: Parameters<ActivityTools['read']>[1]) => activity.read(caller, args),
    read_action: (caller: Caller, args: Parameters<ActivityTools['action']>[1]) => activity.action(caller, args),
  };
}
