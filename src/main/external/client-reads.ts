// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which an app outside Axiboard reads: the same code the
// sessions' tools run (manage/), over what this app may see (client-view.ts),
// without what is about the whole computer or about a session that calls.

import { ActivityTools } from '../manage/activity-tools';
import { AppParts } from '../manage/app-parts';
import { createReadTasks, type ReadTasksArgs } from '../manage/read-tasks';
import { SessionParts } from '../manage/session-parts';
import { createTaskFolders } from '../manage/task-folders';
import { refuse } from '../session-control-messages';
import { createPlanControl, type PlanReadOptions } from '../session-control-tools';
import type { ClientView, ExternalSources } from './client-view';
import type { ExternalPart } from './tool-list';

const UNREADABLE = { problem: 'Axiboard could not read this now.' };
const NAME_ONE = 'Name a "project" or a "sessionId".';
const MIN_QUERY = 3;
/** How long the use of the plans is kept: the services that tell it limit how often they are asked. */
const QUOTA_MS = 60_000;

type Quota = Awaited<ReturnType<AppParts['quota']>>;
type SearchArgs = Parameters<ActivityTools['search']>[1];
type ActivityArgs = Parameters<ActivityTools['read']>[1];

/** The use of the plans is the same for every app: it is asked once a minute at most. */
export class QuotaReads {
  private last: { at: number; answer: Promise<Quota> } | null = null;

  read(now: number, ask: () => Promise<Quota>): Promise<Quota> {
    if (this.last && now - this.last.at < QUOTA_MS) return this.last.answer;
    const answer = ask();
    const kept = { at: now, answer };
    this.last = kept;
    // One that failed is asked again at the next call.
    answer.catch(() => {
      if (this.last === kept) this.last = null;
    });
    return answer;
  }
}

/** The parts of read_axiboard, each without what this app may not know. */
function partsOf({ host, core }: ExternalSources, view: ClientView, quotas: QuotaReads): Record<ExternalPart, () => unknown> {
  const { app } = host;
  const { caller, client, projects, reads, scope } = view;
  const sessions = new SessionParts({
    app,
    db: host.db,
    projects,
    plans: host.plans,
    reads,
    scope,
    limits: core.limits,
    settingsOf: host.settingsFor,
    liveStates: host.liveStates,
    stateOf: core.live.stateOf,
  });
  const parts = new AppParts({ app, projects, reads, scope, named: (who, id) => sessions.named(who, id) });
  return {
    overview: () => sessions.overview(),
    // What a CLI asks, and the prompts of the tasks, are what was said to a session or by it.
    waiting: () => sessions.waiting(caller).sessions.map(({ asks, ...session }) => (client.readsContent && asks ? { ...session, asks } : session)),
    schedules: () => parts.schedules(caller).items.map(({ prompt, ...schedule }) => (client.readsContent ? { ...schedule, prompt } : schedule)),
    notifications: () => parts.notifications(caller).items,
    clis: () => parts.clis(),
    async quota() {
      // Not the account's name: it may be an address.
      const { claude, codex } = await quotas.read(app.now(), () => parts.quota(caller));
      return { claude: { ...claude, account: undefined }, codex };
    },
  };
}

/** What the agents did: of a project or a session that is named, as such an app has none of its own. */
function activityOf({ host }: ExternalSources, { caller, reads, scope }: ClientView) {
  const tools = new ActivityTools({ reads, scope, activity: () => host.app.activity(), refuse });
  const named = <A extends ActivityArgs>(args: A): A => (args.project === undefined && args.sessionId === undefined ? refuse(NAME_ONE) : args);
  return {
    search_actions: (args: SearchArgs) => tools.search(caller, named(args)),
    read_activity: (args: ActivityArgs) => tools.read(caller, named(args)),
    read_action: (args: { id: number }) => tools.action(caller, args),
  };
}

/** The sessions whose title or messages hold some words: always with the list of those it may read. */
function searchIn({ host }: ExternalSources, view: ClientView) {
  const { caller, projects, reads } = view;
  return ({ query, project: given, limit }: { query: string; project?: string; limit: number }) => {
    const words = query.trim();
    if (words.length < MIN_QUERY) refuse('"query" must be text of 3 to 200 characters.');
    const where = given === undefined ? projects.listProjects() : [view.project(given)];
    const sessionIds = [...new Set(where.flatMap((one) => reads.projectRows(one, true).map((row) => row.sessionId)))];
    return host.app.findText({ query: words, limit, sessionIds }).map(({ id, text }) => ({ ...reads.describe(id, caller.id), ...(text ? { text } : {}) }));
  };
}

export function createClientReads(sources: ExternalSources, view: ClientView, quotas: QuotaReads) {
  const { host } = sources;
  const { caller, projects, reads, scope } = view;
  const { readPlan, readEveryPlan, updatePlan } = createPlanControl({
    // What such an app closes is under its own id (plan-marks.ts): it has no session to name.
    plans: host.plans,
    listProjects: () => projects.listProjects(),
    projectOf: () => null,
    refuse,
  });
  const readTasks = createReadTasks({ app: host.app, taskFolders: createTaskFolders({ app: host.app, projects, reads, scope, refuse }), refuse });

  async function readAxiboard({ parts: asked = ['overview'] }: { parts?: ExternalPart[] }) {
    const parts = partsOf(sources, view, quotas);
    // One part that fails says so, and does not take the others with it.
    const read = async (part: ExternalPart): Promise<[string, unknown]> => {
      try {
        return [part, await parts[part]()];
      } catch (err) {
        host.log.error(`[external] could not read "${part}"`, err);
        return [part, UNREADABLE];
      }
    };
    return Object.fromEntries(await Promise.all([...new Set(asked)].map(read)));
  }

  return {
    list_projects: (args: { archived?: boolean }) => reads.listProjects(args),
    list_sessions: (args: { project: string; archived?: boolean; offset?: number }) => reads.listSessions(caller, { scope: 'project', ...args }),
    read_plan: (args: PlanReadOptions) => (args.everyProject ? readEveryPlan(args) : readPlan(caller, args)),
    update_plan: (args: Parameters<typeof updatePlan>[1]) => updatePlan(caller, args),
    read_axiboard: readAxiboard,
    read_session: (args: Parameters<typeof reads.readSession>[1]) => reads.readSession(caller, args),
    search_sessions: searchIn(sources, view),
    ...activityOf(sources, view),
    read_tasks: (args: ReadTasksArgs, signal?: AbortSignal) => readTasks(caller, args, signal),
  };
}
