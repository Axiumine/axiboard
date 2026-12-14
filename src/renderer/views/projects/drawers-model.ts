// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's drawers list and in which groups (legacy projects-view.js, "Sidebar: a project's
// sessions drawer", "Sidebar: sessions that belong to no project" and "Session lists"): whether a
// drawer is open, the plan and todo counts, the sessions that belong to no project, the groupings
// (time, track, state, launcher) with their Pinned group. No DOM here.
import { compareByRank } from '../../../../shared/src/pinned-order';
import { parsePlan, parseTodos } from '../../../../shared/src/plan-parser';
import { E } from './list-env';
import type { SessionFolder, SessionRowProject } from './list-env';
import type { PProject, PSession, PTrack } from './types';

/** A stand-in project for session rows outside every project: no tracks, so no track tag. */
export const NO_PROJECT: SessionRowProject = { id: null, tracks: [], sessions: [] };

export const PANE_GROUP_LIMIT = 8;
export const GROUP_MODES: ReadonlyArray<readonly [string, string]> = [['time', 'Time'], ['track', 'Track'], ['state', 'State'], ['launcher', 'Launched by']];

/** One group of a drawer's list. */
export interface SessionGroup {
  key: string;
  title: string;
  color?: string;
  sessions: PSession[];
  track?: PTrack | null;
  plus?: boolean;
  done?: boolean;
  unlimited?: boolean;
  ordered?: boolean;
}

/** The project's sessions that match the sidebar search, active and archived. */
export function projectSearchMatches(project: PProject): PSession[] {
  const matchIds = E.searchMatchIds;
  if (matchIds === null) return [];
  const full = (E.cachedProjectTreeAll?.projects || []).find(p => p.id === project.id) || project;
  return E.projectSessionsAll(full)
    .filter(s => matchIds.has(s.sessionId))
    .sort((a, b) => E.sessionEventTime(b) - E.sessionEventTime(a));
}

/**
 * Whether a project's drawer is open: the chevron decides. While a search
 * runs, the matches are listed under each project row with their X and the
 * search bar's Stop, so drawers stay closed unless the chevron opens one
 * during that search.
 */
export function projectDrawerOpen(project: PProject): boolean {
  if (E.searchMatchIds !== null) return E.projectsUi.searchDrawerOverride.get(project.id) === true;
  return !!E.projectsUi.expandedProjects[project.id];
}

/** Plan phases done of all, todos open of all: the counts on a project row. */
export function projectDrawerStats(project: PProject): { planDone: number; planTotal: number; todosOpen: number; todosTotal: number } {
  const plan = parsePlan(E.fileContent(project, 'plan-tracker.md'));
  const todos = parseTodos(E.fileContent(project, 'todos.md'));
  // The two files have what is active; the archive is counted with it.
  const archive = E.archivedCounts(project);
  return {
    planDone: plan.done + archive.phasesDone,
    planTotal: plan.phases.length + archive.phases,
    todosOpen: todos.filter(t => !t.done).length,
    todosTotal: todos.length + archive.todos,
  };
}

/** The Sessions tab's folders, each with the sessions no project claims; newest folder first. */
export function sessionsWithoutProject(): Array<{ folder: SessionFolder; sessions: PSession[] }> {
  const matchIds = E.searchMatchIds;
  const searching = matchIds !== null;
  const folders = (searching || E.showArchived) ? E.cachedAllProjects : E.cachedProjects;
  const groups: Array<{ folder: SessionFolder; sessions: PSession[] }> = [];
  for (const folder of folders || []) {
    const sessions = (folder.sessions || [])
      .filter(s => !E.projectForSession(s) && (!searching || (matchIds.has(s.sessionId) && !E.searchExcluded.sessions.has(s.sessionId))))
      .sort((a, b) => E.sessionEventTime(b) - E.sessionEventTime(a));
    if (sessions.length) groups.push({ folder, sessions });
  }
  return groups.sort((a, b) => E.sessionEventTime(b.sessions[0]) - E.sessionEventTime(a.sessions[0]));
}

/** The "No project" row is open by its own toggle, or while a search finds sessions under it. */
export function otherSessionsOpen(): boolean {
  if (E.searchMatchIds !== null) {
    const override = E.projectsUi.searchDrawerOverride.get('other');
    return override !== undefined ? override : true;
  }
  return E.projectsUi.otherOpen;
}

/**
 * A folder starts open unless its newest session is older than the Sessions
 * tab's age limit, the same rule that folds a stale folder there. A search
 * opens every folder with a match.
 */
export function otherFolderOpen(folder: SessionFolder, sessions: PSession[]): boolean {
  if (E.searchMatchIds !== null) return true;
  const chosen = E.projectsUi.otherFolders[folder.projectPath];
  if (chosen !== undefined) return chosen;
  const newest = E.sessionEventTime(sessions[0]);
  return !newest || Date.now() - newest <= E.sessionMaxAgeDays * 86400000;
}

export function trackCwdLabel(project: PProject, track: PTrack | null | undefined): string {
  if (!track?.cwd) return '';
  if (!E.isPathInside(track.cwd, project.root)) return E.pathBasename(track.cwd);
  return track.cwd === project.root ? 'project folder' : track.cwd.slice(project.root.length + 1);
}

/** The grouping every drawer uses. The argument is kept for callers that think per project. */
export function paneGroupMode(_project?: PProject | null): string {
  const mode = E.projectsUi.groupMode;
  return GROUP_MODES.some(([m]) => m === mode) ? mode : 'time';
}

export function startOfDay(date: number | Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Time buckets: what is live now, then today, yesterday, this week, this month, older. */
export function timeBucket(session: PSession, now: number): 'today' | 'yesterday' | 'week' | 'month' | 'older' {
  const t = E.sessionEventTime(session);
  const today = startOfDay(now);
  if (t >= today) return 'today';
  if (t >= today - 86400000) return 'yesterday';
  if (t >= today - 6 * 86400000) return 'week';
  if (t >= today - 29 * 86400000) return 'month';
  return 'older';
}

/**
 * The same rows, grouped three ways. Each group: { key, title, color, sessions,
 * track (Track view), plus (Track view) }. Whatever the grouping, the pinned
 * sessions come first, in a Pinned group of their own in the order they were
 * dragged into (pinned-order.js), and the groups under it leave them out.
 */
export function groupSessions(project: PProject, mode: string): SessionGroup[] {
  // One rule everywhere: the session with the latest event comes first.
  const newestFirst = (a: PSession, b: PSession): number => E.sessionEventTime(b) - E.sessionEventTime(a);
  const byEvent = (list: PSession[]): PSession[] => list.filter(s => !s.archived && !s.starred).sort(newestFirst);
  const all = byEvent(E.projectSessionsAll(project));
  const byRunningFirst = byEvent;
  const pinned = E.projectSessionsAll(project).filter(s => !s.archived && s.starred)
    .sort(compareByRank((s: PSession) => s.pinRank as number | null | undefined, newestFirst));
  const pinnedGroup: SessionGroup[] = pinned.length ? [{ key: 'pinned', title: 'Pinned', sessions: pinned, unlimited: true, ordered: true }] : [];

  if (mode === 'track') {
    const groups: SessionGroup[] = (project.tracks || []).map(track => ({
      key: track.id, title: track.name, color: E.trackColors(project, track).fg, track,
      sessions: byRunningFirst(track.sessions || []), plus: true, done: track.status === 'done',
    }));
    if (project.sessions.length || !groups.length) {
      groups.push({ key: 'general', title: 'General', color: E.trackColors(project, null).fg, track: null, sessions: byRunningFirst(project.sessions), plus: true });
    }
    return [...pinnedGroup, ...groups];
  }

  if (mode === 'launcher') {
    // Who launched them (session-launches.js): in the order of their newest session, the others last.
    const index = E.currentLaunchIndex();
    const groups = new Map<string, SessionGroup>();
    let others: SessionGroup | null = null;
    for (const s of all) {
      const group = E.launchGroupOf(s, index);
      if (!groups.has(group.key)) groups.set(group.key, { key: group.key, title: group.label, sessions: [] });
      (groups.get(group.key) as SessionGroup).sessions.push(s);
      if (group.last) others = groups.get(group.key) as SessionGroup;
    }
    return [...pinnedGroup, ...[...groups.values()].filter(g => g !== others), ...(others ? [others] : [])];
  }

  if (mode === 'state') {
    const attention = all.filter(s => E.sessionState(s) === 'attention');
    const running = all.filter(s => E.sessionState(s) === 'running');
    const idle = all.filter(s => !E.sessionState(s));
    return [
      ...pinnedGroup,
      { key: 'attention', title: 'Needs input', color: '#f0b060', sessions: attention },
      { key: 'running', title: 'Running', color: '#59d46d', sessions: running },
      { key: 'idle', title: 'Idle', sessions: idle },
    ].filter(g => g.sessions.length);
  }

  const now = Date.now();
  const live = all.filter(s => E.sessionState(s));
  const rest = all.filter(s => !E.sessionState(s));
  const buckets: Record<'today' | 'yesterday' | 'week' | 'month' | 'older', PSession[]> = { today: [], yesterday: [], week: [], month: [], older: [] };
  for (const s of rest) buckets[timeBucket(s, now)].push(s);
  return [
    ...pinnedGroup,
    { key: 'now', title: 'Now', sessions: live, unlimited: true },
    { key: 'today', title: 'Today', sessions: buckets.today },
    { key: 'yesterday', title: 'Yesterday', sessions: buckets.yesterday },
    { key: 'week', title: 'Earlier this week', sessions: buckets.week },
    { key: 'month', title: 'Earlier this month', sessions: buckets.month },
    { key: 'older', title: 'Older', sessions: buckets.older },
  ].filter(g => g.sessions.length);
}
