// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects and sessions in one list: by project, as the Projects tab always was, by the agent the sessions are of, or all
// the sessions together. A project without sessions is at the foot of each, and one choice hides them all.

type ListView = 'projects' | 'agents' | 'sessions';

interface ListChoice {
  view: ListView;
  /** Whether the projects without sessions are listed. */
  showsEmpty: boolean;
}

const LIST_VIEWS: readonly [ListView, string][] = [
  ['projects', 'By project'],
  ['agents', 'By agent'],
  ['sessions', 'All sessions'],
];

const EMPTY_LABEL = 'Projects without sessions';
const EMPTY_HEADING = 'No sessions yet';

/** The heading of the sessions that no agent works in. */
const NO_AGENT = 'No agent';

const isListView = (value: unknown): value is ListView => LIST_VIEWS.some(([view]) => view === value);

/** What was saved, or the list as it is at first: by project, with every project in it. */
function listChoice(saved: unknown): ListChoice {
  const { view, showsEmpty } = (typeof saved === 'object' && saved !== null ? saved : {}) as Partial<Record<keyof ListChoice, unknown>>;
  return { view: isListView(view) ? view : 'projects', showsEmpty: showsEmpty !== false };
}

/** The projects with a session, then those without one, unless they are hidden. Each part keeps its order. */
function emptyLast<P>(projects: readonly P[], hasSessions: (project: P) => boolean, showsEmpty: boolean): P[] {
  const full = projects.filter((project) => hasSessions(project));
  return showsEmpty ? [...full, ...projects.filter((project) => !hasSessions(project))] : full;
}

/** What the number beside the checkbox counts, and what a click or a tap on it does. */
function emptyWords(count: number, showsEmpty: boolean, press: 'click' | 'tap' = 'click'): string {
  const what = `${count} project${count === 1 ? '' : 's'} without sessions`;
  return showsEmpty ? `${what}: shown, ${press} to hide them` : `${what}: hidden, ${press} to show them`;
}

interface OfAgent {
  agentId?: string | null | undefined;
  agentName?: string | null | undefined;
}

interface AgentGroup<S> {
  /** Null for the sessions of no agent. */
  agentId: string | null;
  /** The agent's name as its sessions kept it: it may have another now, or be deleted. */
  name: string;
  sessions: S[];
}

/** The sessions under their agents, which come in the order of their first session; those of no agent are the last group. */
function byAgent<S extends OfAgent>(sessions: readonly S[]): AgentGroup<S>[] {
  const groups = new Map<string, AgentGroup<S>>();
  const none: AgentGroup<S> = { agentId: null, name: NO_AGENT, sessions: [] };
  for (const session of sessions) {
    const { agentId } = session;
    const group = agentId ? (groups.get(agentId) ?? { agentId, name: session.agentName || 'Agent', sessions: [] }) : none;
    group.sessions.push(session);
    if (agentId) groups.set(agentId, group);
  }
  return [...groups.values(), ...(none.sessions.length ? [none] : [])];
}

export { LIST_VIEWS, EMPTY_LABEL, EMPTY_HEADING, NO_AGENT, isListView, listChoice, emptyLast, emptyWords, byAgent };
export type { ListView, ListChoice, AgentGroup };
