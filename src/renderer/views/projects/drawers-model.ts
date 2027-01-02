// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's drawers list and in which groups (legacy projects-view.js, "Sidebar: a project's
// sessions drawer", "Sidebar: sessions that belong to no project" and "Session lists"): whether a
// drawer is open, the plan and todo counts, the sessions that belong to no project, the groupings
// (time, track, state, next step, launcher) with their Pinned group and the sessions set aside until later, and the sessions split in one page as one
// group (split-groups.ts). No DOM here.
import { compareByRank } from '../../../../shared/src/pinned-order';
import { parsePlan, parseTodos } from '../../../../shared/src/plan-parser';
import { NEXT_STEPS, nextStepOf } from '../../../../shared/src/session-next-step';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { isSetAside, setAsideIn } from '../../state/session-later';
import { pullRequestsOf } from '../../state/session-pull-requests';
import { E } from './list-env';
import type { SessionFolder, SessionRowProject } from './list-env';
import { keepSplitsWhole, splitsOf } from './split-groups';
import type { SplitGroup } from './split-groups';
import type { PProject, PSession, PTrack } from './types';

/** A stand-in project for session rows outside every project: no tracks, so no track tag. */
export const NO_PROJECT: SessionRowProject = { id: null, tracks: [], sessions: [] };

export const PANE_GROUP_LIMIT = 8;
export const GROUP_MODES: ReadonlyArray<readonly [string, string]> = [
  ['time', 'Time'],
  ['track', 'Track'],
  ['state', 'State'],
  ['next', 'Next step'],
  ['launcher', 'Launched by'],
];

/** What the roll-up dot of a session says, as the next step reads it: a subagent at work is work. */
const DOING: Partial<Record<string, 'attention' | 'working' | 'awaiting'>> = { attention: 'attention', running: 'working', subagent: 'working', awaiting: 'awaiting' };
const STEP_COLORS: Partial<Record<string, string>> = { attention: '#f0b060', working: '#59d46d' };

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
  /** The sessions split in one page, a group each: they are one after the other in `sessions`. */
  splits?: SplitGroup[];
}

/** The sessions of one folder that no project claims. */
interface FolderSessions {
  folder: SessionFolder;
  sessions: PSession[];
  splits?: SplitGroup[];
}

/** Where the sessions no project claims are listed once set aside: after the folders, under a heading that is no folder. */
export const LATER_FOLDER: SessionFolder = { projectPath: 'later', sessions: [] };

/** The groups the saved layouts make of `sessions` (a window without splits has no layouts). One set aside leaves its page's group. */
const pageSplits = (sessions: PSession[]): SplitGroup[] =>
  splitsOf(
    E.splitLayouts?.() ?? [],
    sessions.filter((s) => !isSetAside(s)),
  );
const eventTime = (session: PSession): number => E.sessionEventTime(session);

/** The project's sessions that match the sidebar search, active and archived. */
export function projectSearchMatches(project: PProject): PSession[] {
  const matchIds = E.searchMatchIds;
  if (matchIds === null) return [];
  const full = (E.cachedProjectTreeAll?.projects || []).find((p) => p.id === project.id) || project;
  return E.projectSessionsAll(full)
    .filter((s) => matchIds.has(s.sessionId))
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
    todosOpen: todos.filter((t) => !t.done).length,
    todosTotal: todos.length + archive.todos,
  };
}

/** The Sessions tab's folders, each with the sessions no project claims; newest folder first, then those set aside. The matches of a search are not grouped by page. */
export function sessionsWithoutProject(): FolderSessions[] {
  const matchIds = E.searchMatchIds;
  const searching = matchIds !== null;
  const folders = searching || E.showArchived ? E.cachedAllProjects : E.cachedProjects;
  const groups: FolderSessions[] = [];
  for (const folder of folders || []) {
    const sessions = (maybe(folder.sessions) || []).filter((s) => !E.projectForSession(s) && (!searching || (matchIds.has(s.sessionId) && !E.searchExcluded.sessions.has(s.sessionId)))).sort((a, b) => E.sessionEventTime(b) - E.sessionEventTime(a));
    if (sessions.length) groups.push({ folder, sessions });
  }
  groups.sort((a, b) => E.sessionEventTime(present(b.sessions[0], 'session of the folder')) - E.sessionEventTime(present(a.sessions[0], 'session of the folder')));
  if (searching) return groups;
  const aside = setAsideIn(groups.flatMap((group) => group.sessions));
  const listed = groups.map((group) => ({ ...group, sessions: group.sessions.filter((s) => !isSetAside(s)) })).filter((group) => group.sessions.length);
  return [...listed.flatMap((group) => keepSplitsWhole([group], pageSplits(group.sessions), eventTime)), ...(aside.length ? [{ folder: LATER_FOLDER, sessions: aside }] : [])];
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
  if (folder === LATER_FOLDER) return true;
  // A group stands where its first session would: the first row may not be the newest.
  const newest = Math.max(...sessions.map(eventTime));
  return !newest || Date.now() - newest <= E.sessionMaxAgeDays * 86400000;
}

export function trackCwdLabel(project: PProject, track: PTrack | null | undefined): string {
  if (!track?.cwd) return '';
  if (!E.isPathInside(track.cwd, project.root)) return E.pathBasename(track.cwd);
  return track.cwd === project.root ? 'project folder' : track.cwd.slice(project.root.length + 1);
}

/** The grouping every drawer uses. The argument is kept for callers that think per project: it is not read. */
export const paneGroupMode: (project?: PProject | null) => string = () => {
  const mode = E.projectsUi.groupMode;
  return GROUP_MODES.some(([m]) => m === mode) ? mode : 'time';
};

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

/** A session of a list before its groups: every grouping has the newest event first. */
const newestFirst = (a: PSession, b: PSession): number => E.sessionEventTime(b) - E.sessionEventTime(a);
/** The sessions the groupings list: not archived, not pinned or set aside (those have a group of their own), newest first. */
const byEvent = (list: PSession[]): PSession[] => list.filter((s) => !s.archived && !s.starred && !isSetAside(s)).sort(newestFirst);

/** One group per track, General last; each with its +, also when it is empty. */
function trackGroups(project: PProject): SessionGroup[] {
  const groups: SessionGroup[] = (project.tracks || []).map((track) => ({
    key: track.id,
    title: track.name,
    color: E.trackColors(project, track).fg,
    track,
    sessions: byEvent(maybe(track.sessions) || []),
    plus: true,
    done: track.status === 'done',
  }));
  if (project.sessions.length || !groups.length) {
    groups.push({ key: 'general', title: 'General', color: E.trackColors(project, null).fg, track: null, sessions: byEvent(project.sessions), plus: true });
  }
  return groups;
}

/** Who launched them (session-launches.js): in the order of their newest session, the others last. */
function launcherGroups(all: PSession[]): SessionGroup[] {
  const index = E.currentLaunchIndex();
  const groups = new Map<string, SessionGroup>();
  let others: SessionGroup | null = null;
  for (const s of all) {
    const group = E.launchGroupOf(s, index);
    const kept = groups.get(group.key) ?? { key: group.key, title: group.label, sessions: [] };
    groups.set(group.key, kept);
    kept.sessions.push(s);
    if (group.last) others = kept;
  }
  return [...[...groups.values()].filter((g) => g !== others), ...(others ? [others] : [])];
}

function stateGroups(all: PSession[]): SessionGroup[] {
  return [
    { key: 'attention', title: 'Needs you', color: '#f0b060', sessions: all.filter((s) => E.sessionState(s) === 'attention') },
    { key: 'running', title: 'Open', color: '#59d46d', sessions: all.filter((s) => E.sessionState(s) === 'running') },
    { key: 'idle', title: 'Idle', sessions: all.filter((s) => !E.sessionState(s)) },
  ];
}

/** What each waits for: the user, itself, the review of its pull requests, nothing (shared/src/session-next-step.ts). */
function nextStepGroups(all: PSession[]): SessionGroup[] {
  const steps = new Map(all.map((s) => [s, nextStepOf(DOING[E.groupState([s])] ?? 'idle', pullRequestsOf(s.sessionId))]));
  return NEXT_STEPS.map(([key, title]) => ({ key, title, sessions: all.filter((s) => steps.get(s) === key), ...(STEP_COLORS[key] && { color: STEP_COLORS[key] }) }));
}

function timeGroups(all: PSession[]): SessionGroup[] {
  const now = Date.now();
  const buckets: Record<'today' | 'yesterday' | 'week' | 'month' | 'older', PSession[]> = { today: [], yesterday: [], week: [], month: [], older: [] };
  for (const s of all) if (!E.sessionState(s)) buckets[timeBucket(s, now)].push(s);
  return [
    { key: 'now', title: 'Now', sessions: all.filter((s) => E.sessionState(s)), unlimited: true },
    { key: 'today', title: 'Today', sessions: buckets.today },
    { key: 'yesterday', title: 'Yesterday', sessions: buckets.yesterday },
    { key: 'week', title: 'Earlier this week', sessions: buckets.week },
    { key: 'month', title: 'Earlier this month', sessions: buckets.month },
    { key: 'older', title: 'Older', sessions: buckets.older },
  ];
}

function groupsOfMode(project: PProject, mode: string): SessionGroup[] {
  if (mode === 'track') return trackGroups(project);
  const all = byEvent(E.projectSessionsAll(project));
  if (mode === 'launcher') return launcherGroups(all);
  if (mode === 'next') return nextStepGroups(all);
  return mode === 'state' ? stateGroups(all) : timeGroups(all);
}

/** One group per name of track, in the order of their newest session. */
function namedGroups(all: PSession[], nameOf: (session: PSession) => string): SessionGroup[] {
  const names = [...new Set(all.map(nameOf))];
  return names.map((name) => ({ key: name, title: name, sessions: all.filter((s) => nameOf(s) === name) }));
}

/**
 * The groups of the list of all the sessions, by the same choice as the drawers: the pinned first, then those of the mode,
 * the archived last. A session set aside is not given here: that list has a heading of its own for it.
 */
export function groupAllSessions(sessions: PSession[], mode: string, trackName: (session: PSession) => string): SessionGroup[] {
  const pinned = sessions.filter((s) => !s.archived && s.starred);
  const all = byEvent(sessions);
  const byMode: Partial<Record<string, () => SessionGroup[]>> = { track: () => namedGroups(all, trackName), launcher: () => launcherGroups(all), next: () => nextStepGroups(all), state: () => stateGroups(all) };
  const groups = (byMode[mode] ?? (() => timeGroups(all)))();
  const archived = sessions.filter((s) => s.archived);
  return [{ key: 'pinned', title: 'Pinned', sessions: pinned }, ...groups, { key: 'archived', title: 'Archived', sessions: archived }].filter((group) => group.sessions.length);
}

/**
 * The same rows, grouped five ways. Each group: { key, title, color, sessions,
 * splits, track (Track view), plus (Track view) }. Whatever the grouping, the pinned
 * sessions come first, in a Pinned group of their own in the order they were
 * dragged into (pinned-order.js), and the groups under it leave them out; the ones
 * set aside until later, pinned or not, come last. The
 * sessions split in one page stay together, in the first group that has one of them.
 */
export function groupSessions(project: PProject, mode: string): SessionGroup[] {
  const listed = E.projectSessionsAll(project);
  const pinned = listed.filter((s) => !s.archived && s.starred && !isSetAside(s)).sort(compareByRank((s: PSession) => s.pinRank, newestFirst));
  const groups: SessionGroup[] = [{ key: 'pinned', title: 'Pinned', sessions: pinned, unlimited: true, ordered: true }, ...groupsOfMode(project, mode), { key: 'later', title: 'Later', sessions: setAsideIn(listed.filter((s) => !s.archived)) }];
  // A track keeps its heading when it is empty, with the + of a session in it.
  return keepSplitsWhole(groups, pageSplits(listed), eventTime).filter((g) => g.sessions.length || g.plus);
}
