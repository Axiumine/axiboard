// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session looks into what the agents did: search_actions,
// read_activity and read_action. As with search_sessions, it sees the sessions
// the user lets it read (read-scope.ts), and what a project turned off is not
// there. manage-tools.ts describes them.

import type { ActivityAction, ActivityTotals } from '../../../shared/src/activity-types';
import { signalText } from '../../../shared/src/activity-text';
import type { ActionText } from '../activity/read-action';
import type { ActionPlace } from '../activity/queries';
import { rangeOf, type ActivityService } from '../activity/service';
import type { Caller, SessionReads } from '../session-control-read';
import type { ReadScope } from './read-scope';

/** What the app gives of the activity (app/activity-wiring.ts). */
export interface ActivitySource {
  service: ActivityService;
  /** What an action was given and answered, read from its transcript. */
  readText: (action: ActionPlace & { sessionId: string }) => Promise<ActionText>;
}

interface ActivityToolsDeps {
  reads: Pick<SessionReads, 'projectToRead' | 'readableId'>;
  scope: Pick<ReadScope, 'mayRead' | 'mayReadProject'>;
  activity: () => ActivitySource;
  refuse: (message: string) => never;
}

interface Span {
  since?: string;
  until?: string;
}
interface SearchArgs extends Span {
  text?: string;
  tool?: string;
  failed?: boolean;
  sessionId?: string;
  project?: string;
  after?: number;
  limit: number;
}
interface ActivityArgs extends Span {
  sessionId?: string;
  project?: string;
}

const NO_PROJECT = 'Your session is in no project: name one, or a session.';
const NOT_KEPT = 'This session is in no project: what is done is kept only for the sessions of a project.';
const NO_INDEX = 'The index of the actions is turned off in the settings of this project.';
const NO_ACTION = 'There is no action with this id among those you may read.';
const NOT_A_TIME = 'must be a time such as 2026-01-31T09:00:00Z.';
const TARGET_SHOWN = 300;
const TOOLS_SHOWN = 15;
const COMMANDS_SHOWN = 10;
const LARGEST_SHOWN = 10;

const listed = ({ id, sessionId, at, tool, target, state, durationMs, agent, outputChars }: ActivityAction) => ({
  id,
  sessionId,
  at,
  tool,
  state,
  durationMs,
  ...(outputChars !== undefined && { outputChars }),
  target: target.length > TARGET_SHOWN ? `${target.slice(0, TARGET_SHOWN)}…` : target,
  ...(agent && { subagent: agent }),
});

export class ActivityTools {
  private readonly deps: ActivityToolsDeps;

  constructor(deps: ActivityToolsDeps) {
    this.deps = deps;
  }

  private span({ since, until }: Span): Span {
    for (const [name, value] of Object.entries({ since, until })) {
      if (value !== undefined && Number.isNaN(Date.parse(value))) this.deps.refuse(`"${name}" ${NOT_A_TIME}`);
    }
    return { ...(since && { since: new Date(since).toISOString() }), ...(until && { until: new Date(until).toISOString() }) };
  }

  /** The sessions a call is about, of those the caller may read: one, or a project's. */
  private sessionsFor(caller: Caller, { sessionId, project: given }: ActivityArgs): { ids: string[]; projectId: string | null } {
    const { activity, reads, refuse, scope } = this.deps;
    const { service } = activity();
    if (sessionId !== undefined) {
      // By the id it has now: Codex and OpenCode give a session another one after it has started.
      const id = this.isReadable(caller, sessionId) ? sessionId : reads.readableId(caller, sessionId);
      const projectId = service.projectOf(id) ?? null;
      if (projectId === null && !service.isKept(id)) refuse(NOT_KEPT);
      return { ids: [id], projectId };
    }
    const project = reads.projectToRead(caller, given) ?? refuse(NO_PROJECT);
    if (!service.settings(project.id).index) refuse(NO_INDEX);
    const ids = service.sessionsOf(project.id).map((session) => session.sessionId);
    return { ids: scope.mayReadProject(caller.id, project.id) ? ids : ids.filter((id) => scope.mayRead(caller.id, id)), projectId: project.id };
  }

  /** Whether the index has a session that the caller may read as one of its project's, whatever is left of its transcript. */
  private isReadable(caller: Caller, sessionId: string): boolean {
    const { activity, scope } = this.deps;
    const projectId = activity().service.projectOf(sessionId);
    return projectId !== undefined && scope.mayReadProject(caller.id, projectId);
  }

  search(caller: Caller, { limit, text, tool, failed, after, sessionId, project, ...times }: SearchArgs) {
    const { ids } = this.sessionsFor(caller, { ...(sessionId && { sessionId }), ...(project && { project }) });
    const { actions, more } = this.deps.activity().service.queries.search(ids, {
      ...this.span(times),
      limit,
      ...(text && { text }),
      ...(tool && { tool }),
      ...(sessionId && ids[0] && { sessionId: ids[0] }),
      ...(after && { after }),
      ...(failed && { state: 'error' as const }),
    });
    return { sessionsSearched: ids.length, actions: actions.map(listed), more };
  }

  read(caller: Caller, { sessionId, project, ...times }: ActivityArgs) {
    const { service } = this.deps.activity();
    const { ids, projectId } = this.sessionsFor(caller, { ...(sessionId && { sessionId }), ...(project && { project }) });
    const settings = projectId ? service.settings(projectId) : null;
    const range = rangeOf(ids, this.span(times));
    const totals: ActivityTotals = service.queries.totals(range);
    const largest = service.queries.largest(range, LARGEST_SHOWN);
    return {
      totals,
      tools: service.queries.tools(range).slice(0, TOOLS_SHOWN),
      repeatedCommands: service.queries.commands(range, COMMANDS_SHOWN),
      ...(largest.length > 0 && { largestOutputs: largest.map(listed) }),
      ...(settings?.cost !== false && { usage: service.queries.usage(range) }),
      ...(settings?.review !== false && { signals: service.signals(range).map((signal) => ({ ...signalText(signal), actions: signal.actions })) }),
    };
  }

  async action(caller: Caller, { id }: { id: number }) {
    const { activity, refuse, scope } = this.deps;
    const { service, readText } = activity();
    const found = service.queries.action(id);
    if (!found || !(this.isReadable(caller, found.sessionId) || scope.mayRead(caller.id, found.sessionId))) return refuse(NO_ACTION);
    const { path, cli, ...action } = found;
    return { ...listed(action), ...(await readText({ path, cli, callId: action.callId, sessionId: action.sessionId })) };
  }
}
