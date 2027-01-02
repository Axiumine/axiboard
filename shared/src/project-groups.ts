// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects as the desktop's Projects tab shows them (projects-view.js): grouped by state and rolled up from their
// sessions. The phone app and Axiboard Server read it.

import { compareByRank } from './pinned-order';
import { rowState, shownState } from './session-rows';
import type { LiveState, Notices, RowState, Session, ShownState } from './session-rows';
import { projectSnoozed } from './snooze';
import type { Project, ProjectPlan, Track } from './remote/dto';

type LiveMap = Record<string, LiveState>;

type RowStat = { key: 'plan' | 'todos' | 'tracks' | 'sessions'; label: string; value: string };

type ProjectGroups = { starred: Project[]; active: Project[]; snoozed: Project[]; done: Project[] };

function projectSessions(project: Project): Session[] {
  return [...project.sessions, ...project.tracks.flatMap((track) => track.sessions)];
}

/**
 * The numbers on a project row's second line, as the desktop's Projects tab shows them: plan phases done of all, todos
 * open of all, open tracks, and sessions that are not archived. A long dash means none, so there is still something to
 * tap; "…" means the plan has not arrived yet (undefined), and a plan that could not be read (null) counts as none.
 */
function projectRowStats(project: Project, plan: Pick<ProjectPlan, 'plan' | 'todos'> | null | undefined): RowStat[] {
  const ratio = (part: number, whole: number): string => {
    if (plan === undefined) return '…';
    return whole ? `${part}/${whole}` : '—';
  };
  const count = (value: number): string => (value ? String(value) : '—');
  const todos = plan?.todos ?? [];
  return [
    { key: 'plan', label: 'Plan', value: ratio(plan?.plan.done ?? 0, plan?.plan.phases.length ?? 0) },
    { key: 'todos', label: 'Todos', value: ratio(todos.filter((t) => !t.done).length, todos.length) },
    { key: 'tracks', label: 'Tracks', value: count(project.tracks.filter((t) => t.status !== 'done').length) },
    { key: 'sessions', label: 'Sessions', value: count(projectSessions(project).filter((s) => !s.archived).length) },
  ];
}

const URGENCY: readonly RowState[] = ['attention', 'busy', 'subagent', 'unread', 'running', 'idle'];

/** The most urgent state among sessions, as a project's dot shows it. */
function rollupState(sessions: readonly Session[], live: LiveMap, notices: Notices): RowState {
  const states = new Set(sessions.map((session) => rowState(session.sessionId, live[session.sessionId], notices)));
  return URGENCY.find((state) => states.has(state)) ?? 'idle';
}

const SHOWN_URGENCY: readonly ShownState[] = ['attention', 'busy', 'subagent', 'awaiting', 'unread', 'running', 'idle'];

/** As rollupState, where a session that awaits is shown: after what works, before what was not read, as the desktop's dot. */
function shownRollup(sessions: readonly Session[], live: LiveMap, notices: Notices): ShownState {
  const states = new Set(sessions.map((session) => shownState(session.sessionId, live[session.sessionId], notices)));
  return SHOWN_URGENCY.find((state) => states.has(state)) ?? 'idle';
}

const starFirst = (a: Project, b: Project): number => Number(!!b.starred) - Number(!!a.starred);

const byStarRank = compareByRank(
  (project: Project) => project.starRank,
  () => 0,
);

/**
 * Starred (the starred ones at work), active, snoozed (until it wakes, or a session needs you) and done, as the desktop's
 * sidebar: a snoozed or finished project keeps its shelf, starred ones first there. Starred is in the order it was
 * dragged into; one starred since comes after, in the desktop's order.
 */
function groupProjects(projects: readonly Project[], { now = Date.now(), live = {}, notices }: { now?: number; live?: LiveMap; notices: Notices }): ProjectGroups {
  const groups: ProjectGroups = { starred: [], active: [], snoozed: [], done: [] };
  for (const project of projects) {
    if (project.status === 'done') groups.done.push(project);
    else if (projectSnoozed(project, now, rollupState(projectSessions(project), live, notices) === 'attention')) groups.snoozed.push(project);
    else (project.starred ? groups.starred : groups.active).push(project);
  }
  groups.starred.sort(byStarRank);
  groups.snoozed.sort(starFirst);
  groups.done.sort(starFirst);
  return groups;
}

/** Where a session for the project (or one of its tracks) starts. */
function launchTarget(project: Project, track: Track | null): { projectPath: string; projectId: string; trackId: string | null } {
  return { projectPath: track?.cwd || project.defaultCwd || project.root, projectId: project.id, trackId: track?.id || null };
}

export { projectSessions, projectRowStats, rollupState, shownRollup, groupProjects, launchTarget };
export type { RowStat, ProjectGroups };
