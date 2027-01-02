// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of read_axiboard about sessions and projects: the caller itself,
// what the user has in front, how each project is, and which sessions wait for
// the user. A session of another project is told by its project alone, unless
// the user lets sessions read every project (read-scope.ts).

import { originOf, originWords, starterIdOf } from '../../../shared/src/session-origin';
import type { LaunchLimits, LimitSettings } from '../launch-limits';
import type { Caller, SessionReads } from '../session-control-read';
import { isOpenProject } from '../session-control-read';
import type { PlanTools } from '../session-control-tools';
import type { ControlLiveState, Project, SessionMeta } from '../session-control-types';
import type { ManageSources } from './manage-types';
import type { ScopeRules } from './read-scope';

export interface SessionPartsDeps {
  app: ManageSources;
  db: { getMeta(id: string): SessionMeta | null | undefined };
  projects: { listProjects(): Project[] };
  plans: PlanTools | undefined;
  reads: SessionReads;
  scope: ScopeRules;
  limits: LaunchLimits;
  settingsOf: (callerId: string) => LimitSettings;
  liveStates: () => ControlLiveState[];
  stateOf: (id: string) => string;
}

type Count = 'openSessions' | 'working' | 'waiting' | 'awaiting' | 'unread' | 'runningTasks' | 'openPhases' | 'openTodos';
type Counts = Partial<Record<Count, number>>;

function starterOf(meta: SessionMeta | null | undefined): string {
  if (meta?.scheduleId) return 'a schedule';
  if (starterIdOf(meta?.launchedBy)) return 'a session';
  const origin = originWords(originOf(meta?.launchedBy));
  return origin ? `the user, ${origin.how}` : 'the user';
}

export class SessionParts {
  private readonly deps: SessionPartsDeps;

  constructor(deps: SessionPartsDeps) {
    this.deps = deps;
  }

  me({ id }: Caller) {
    const { db, limits, reads, scope, settingsOf } = this.deps;
    const room = limits.roomFor(id, settingsOf(id));
    return {
      ...reads.describe(id, id),
      startedBy: starterOf(db.getMeta(id)),
      reads: scope.level(id),
      ...('refusal' in room ? { mayStart: 0, whyNot: room.refusal } : { mayStart: room.more }),
    };
  }

  /** A session in few words, with its title only if `caller` may know it. */
  named({ id: callerId }: Caller, sessionId: string): { sessionId: string; title?: string; project?: string } {
    const { reads, scope } = this.deps;
    const { title, projectName } = reads.describe(sessionId, callerId);
    return {
      sessionId,
      ...(title && scope.mayName(callerId, sessionId) ? { title } : {}),
      ...(projectName ? { project: projectName } : {}),
    };
  }

  async screen(caller: Caller) {
    const { app, projects } = this.deps;
    const { view, sessionId, projectId, tab } = (await app.place()) ?? { view: 'none' };
    const project = projects.listProjects().find(({ id }) => id === projectId);
    return {
      view,
      ...(sessionId ? this.named(caller, sessionId) : {}),
      ...(project ? { project: project.name } : {}),
      ...(tab ? { tab } : {}),
    };
  }

  /** The agents' sessions that are open now. */
  private openSessions(): ControlLiveState[] {
    return this.deps.liveStates().filter((session) => session.type === 'cli' && !session.exited);
  }

  overview() {
    const { app, projects, reads, stateOf } = this.deps;
    const counts = new Map<string, Counts>();
    const add = (project: Project | null | undefined, what: Count, more = 1): void => {
      if (!project || !more) return;
      const of = counts.get(project.id) ?? {};
      counts.set(project.id, { ...of, [what]: (of[what] ?? 0) + more });
    };
    for (const { sessionId } of this.openSessions()) {
      const project = reads.projectOfSession(sessionId);
      const state = stateOf(sessionId);
      add(project, 'openSessions');
      if (state === 'working' || state === 'waiting' || state === 'awaiting') add(project, state);
    }
    for (const id of app.unread()) add(reads.projectOfSession(id), 'unread');
    for (const { projectPath } of app.runningTasks()) add(reads.projectHolding(projectPath), 'runningTasks');
    const open = projects.listProjects().filter(isOpenProject);
    for (const project of open)
      this.addPlan(project, (what, more) => {
        add(project, what, more);
      });
    return open.map(({ id, name }) => ({ project: name, projectId: id, ...counts.get(id) }));
  }

  private addPlan({ id }: Project, add: (what: Count, more: number) => void): void {
    const plan = this.deps.plans?.read(id);
    if (!plan || 'error' in plan) return;
    const isOpen = (entry: { done: boolean; archivedAt?: string | null }): boolean => !entry.done && !entry.archivedAt;
    add('openPhases', plan.phases.filter(isOpen).length);
    add('openTodos', plan.todos.filter(isOpen).length);
  }

  waiting(caller: Caller) {
    const { app, scope, stateOf } = this.deps;
    const ids = this.openSessions()
      .map(({ sessionId }) => sessionId)
      .filter((id) => stateOf(id) === 'waiting');
    const own = ids.filter((id) => scope.mayName(caller.id, id));
    const alerts = new Map(
      app
        .alerts()
        .filter((alert) => alert.kind === 'attention')
        .map((alert) => [alert.sessionId, alert]),
    );
    return {
      sessions: own.map((id) => {
        const alert = alerts.get(id);
        return {
          ...this.named(caller, id),
          // The CLI's own line: what kind of thing it asks, not the question.
          ...(alert ? { asks: alert.body } : {}),
          ...(alert?.at ? { since: new Date(alert.at).toISOString() } : {}),
        };
      }),
      inOtherProjects: ids.length - own.length,
    };
  }
}
