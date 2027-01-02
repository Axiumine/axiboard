// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// drawers-model.ts: what a project's drawer lists: the sessions a search finds, the sessions no project claims, the groups of a drawer
// (by time, track, state or launcher, the pinned ones first), and the small rules around them.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    env: spyBag(
      'archivedCounts',
      'cachedAllProjects',
      'cachedProjectTreeAll',
      'cachedProjects',
      'currentLaunchIndex',
      'fileContent',
      'groupState',
      'isPathInside',
      'launchGroupOf',
      'pathBasename',
      'projectForSession',
      'projectSessionsAll',
      'projectsUi',
      'searchExcluded',
      'searchMatchIds',
      'sessionEventTime',
      'sessionMaxAgeDays',
      'sessionState',
      'showArchived',
      'trackColors',
    ),
  };
});

vi.mock('./list-env', () => ({ E: bags.env }));

import { LATER_FOLDER, groupSessions, otherFolderOpen, otherSessionsOpen, paneGroupMode, projectDrawerOpen, projectDrawerStats, projectSearchMatches, sessionsWithoutProject, startOfDay, timeBucket, trackCwdLabel } from './drawers-model';
import { sessionsLater } from '../../state/session-later';
import { sessionPullRequests } from '../../state/session-pull-requests';
import type { SessionFolder } from './list-env';
import type { PProject, PSession, PTrack } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';

const { env } = bags;
const DAY = 86_400_000;
const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
const session = (sessionId: string, t = 0, extra: Record<string, unknown> = {}): PSession => ({ sessionId, t, ...extra });
const ids = (sessions: PSession[]): string[] => sessions.map((s) => s.sessionId);
const project = (extra: Record<string, unknown> = {}): PProject => partly<PProject>({ id: 'p1', root: '/demo/p', sessions: [], tracks: [], ...extra });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  Object.assign(env, { searchMatchIds: null });
  Object.assign(env, { showArchived: false });
  Object.assign(env, { projectsUi: { searchDrawerOverride: new Map<string, boolean>(), expandedProjects: {}, otherOpen: false, otherFolders: {}, groupMode: 'time' } });
  env.sessionEventTime.mockImplementation((s: { t: number } | undefined) => s?.t ?? 0);
  env.projectSessionsAll.mockImplementation((p: { sessions: PSession[] }) => p.sessions);
  env.projectForSession.mockReturnValue(null);
  env.sessionState.mockReturnValue('');
  env.trackColors.mockReturnValue({ fg: 'red' });
  Object.assign(env, { searchExcluded: { sessions: new Set(), projects: new Set() } });
});

afterEach(() => {
  sessionsLater.set({ isOn: false, bySession: {} });
  vi.useRealTimers();
});

describe('projectSearchMatches', () => {
  test('is nothing while no search runs', () => {
    expect(projectSearchMatches(project())).toEqual([]);
  });

  test('is the matching sessions of the project, from its full copy in the tree, the newest first', () => {
    Object.assign(env, { searchMatchIds: new Set(['a', 'c']) });
    Object.assign(env, { cachedProjectTreeAll: { projects: [project({ sessions: [session('a', 1), session('b', 9), session('c', 5)] })] } });
    expect(ids(projectSearchMatches(project()))).toEqual(['c', 'a']);
  });

  test('falls back to the project itself when the full tree has no copy of it, or no tree at all', () => {
    Object.assign(env, { searchMatchIds: new Set(['a']) });
    const mine = project({ sessions: [session('a', 1)] });
    Object.assign(env, { cachedProjectTreeAll: { projects: [project({ id: 'other' })] } });
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
    Object.assign(env, { cachedProjectTreeAll: {} });
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
    Object.assign(env, { cachedProjectTreeAll: null });
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
  });
});

describe('projectDrawerOpen and projectDrawerStats', () => {
  test('a drawer is open by its chevron, and during a search only by an override of that search', () => {
    expect(projectDrawerOpen(project())).toBe(false);
    unchecked<{ expandedProjects: Record<string, boolean> }>(env.projectsUi).expandedProjects.p1 = true;
    expect(projectDrawerOpen(project())).toBe(true);
    Object.assign(env, { searchMatchIds: new Set() });
    expect(projectDrawerOpen(project())).toBe(false);
    unchecked<{ searchDrawerOverride: Map<string, boolean> }>(env.projectsUi).searchDrawerOverride.set('p1', true);
    expect(projectDrawerOpen(project())).toBe(true);
  });

  test('the counts of a row are the plan phases done, the open todos and what the archive holds', () => {
    env.fileContent.mockImplementation((_project: unknown, name: string) => (name === 'plan-tracker.md' ? '## [x] One\n- [x] a\n\n## Two\n- [ ] b\n' : '- [ ] open\n- [x] done\n'));
    env.archivedCounts.mockReturnValue({ phases: 2, phasesDone: 1, todos: 3, todosDone: 1 });
    const stats = projectDrawerStats(project());
    expect([stats.planTotal, stats.todosOpen, stats.todosTotal]).toEqual([4, 1, 5]);
    expect(stats.planDone).toBeGreaterThanOrEqual(1);
  });
});

describe('sessionsWithoutProject', () => {
  const folder = (projectPath: string, sessions?: PSession[]): { projectPath: string; sessions?: PSession[] } => (sessions === undefined ? { projectPath } : { projectPath, sessions });

  test('lists each folder with the sessions no project claims, the folder of the newest session first', () => {
    Object.assign(env, { cachedProjects: [folder('/a', [session('a1', 1), session('a2', 2)]), folder('/b', [session('b1', 9)]), folder('/c', [session('c1', 5)]), folder('/d'), folder('/e', [])] });
    env.projectForSession.mockImplementation((s: { sessionId: string }) => (s.sessionId === 'c1' ? { project: {} } : null));
    const groups = sessionsWithoutProject();
    expect(groups.map((g) => g.folder.projectPath)).toEqual(['/b', '/a']);
    expect(ids(must(groups[1]).sessions)).toEqual(['a2', 'a1']);
  });

  test('those set aside leave their folders for a last list, the first to come back first; a search finds them where they are', () => {
    Object.assign(env, { cachedProjects: [folder('/a', [session('a1', 1), session('a2', 2)]), folder('/b', [session('b1', 9)])] });
    sessionsLater.set({ isOn: true, bySession: { a2: { until: '2027-01-06T09:00:00.000Z', note: '' }, b1: { until: '2027-01-05T09:00:00.000Z', note: '' } } });
    expect(sessionsWithoutProject().map((g) => [g.folder.projectPath, ids(g.sessions)])).toEqual([
      ['/a', ['a1']],
      [LATER_FOLDER.projectPath, ['b1', 'a2']],
    ]);
    Object.assign(env, { searchMatchIds: new Set(['a1', 'a2']), cachedAllProjects: env.cachedProjects });
    expect(sessionsWithoutProject().map((g) => [g.folder.projectPath, ids(g.sessions)])).toEqual([['/a', ['a2', 'a1']]]);
  });

  test('reads the folders with the archived ones when they show, and has none when there are no folders', () => {
    Object.assign(env, { cachedProjects: [folder('/a', [session('a1')])] });
    Object.assign(env, { cachedAllProjects: [folder('/z', [session('z1')])] });
    expect(sessionsWithoutProject().map((g) => g.folder.projectPath)).toEqual(['/a']);
    Object.assign(env, { showArchived: true });
    expect(sessionsWithoutProject().map((g) => g.folder.projectPath)).toEqual(['/z']);
    Object.assign(env, { cachedAllProjects: undefined });
    expect(sessionsWithoutProject()).toEqual([]);
  });

  test('a search keeps the sessions it found that are not left out of it', () => {
    Object.assign(env, { searchMatchIds: new Set(['a1', 'a2']) });
    Object.assign(env, { searchExcluded: { sessions: new Set(['a2']), projects: new Set() } });
    Object.assign(env, { cachedAllProjects: [folder('/a', [session('a1'), session('a2'), session('a3')])] });
    expect(sessionsWithoutProject().flatMap((g) => ids(g.sessions))).toEqual(['a1']);
  });
});

describe('the "No project" drawer', () => {
  test('is open by its own toggle, or by a search unless that search closed it', () => {
    expect(otherSessionsOpen()).toBe(false);
    unchecked<{ otherOpen: boolean }>(env.projectsUi).otherOpen = true;
    expect(otherSessionsOpen()).toBe(true);
    Object.assign(env, { searchMatchIds: new Set() });
    expect(otherSessionsOpen()).toBe(true);
    unchecked<{ searchDrawerOverride: Map<string, boolean> }>(env.projectsUi).searchDrawerOverride.set('other', false);
    expect(otherSessionsOpen()).toBe(false);
  });

  test('a folder is open when the search is, when the user chose it, or while its newest session is recent', () => {
    Object.assign(env, { sessionMaxAgeDays: 3 });
    const folder = partly<SessionFolder>({ projectPath: '/a' });
    expect(otherFolderOpen(folder, [session('a', NOW - DAY)])).toBe(true);
    expect(otherFolderOpen(folder, [session('a', NOW - 4 * DAY)])).toBe(false);
    expect(otherFolderOpen(folder, [session('a', 0)])).toBe(true);
    expect(otherFolderOpen(LATER_FOLDER, [session('a', NOW - 90 * DAY)])).toBe(true);
    unchecked<{ otherFolders: Record<string, boolean> }>(env.projectsUi).otherFolders['/a'] = false;
    expect(otherFolderOpen(folder, [session('a', NOW)])).toBe(false);
    Object.assign(env, { searchMatchIds: new Set() });
    expect(otherFolderOpen(folder, [session('a', 1)])).toBe(true);
  });
});

describe('small rules', () => {
  test('trackCwdLabel says where a track works', () => {
    env.isPathInside.mockImplementation((path: string, root: string) => path.startsWith(root));
    env.pathBasename.mockImplementation((path: string) => path.split('/').pop());
    expect(trackCwdLabel(project(), null)).toBe('');
    expect(trackCwdLabel(project(), partly<PTrack>({ id: 't' }))).toBe('');
    expect(trackCwdLabel(project(), partly<PTrack>({ cwd: '/elsewhere/repo' }))).toBe('repo');
    expect(trackCwdLabel(project(), partly<PTrack>({ cwd: '/demo/p' }))).toBe('project folder');
    expect(trackCwdLabel(project(), partly<PTrack>({ cwd: '/demo/p/sub/dir' }))).toBe('sub/dir');
  });

  test('paneGroupMode is the chosen grouping, or time when it is none of them', () => {
    const ui = unchecked<{ groupMode: string }>(env.projectsUi);
    for (const mode of ['time', 'track', 'state', 'next', 'launcher']) {
      ui.groupMode = mode;
      expect(paneGroupMode()).toBe(mode);
    }
    ui.groupMode = 'bogus';
    expect(paneGroupMode(project())).toBe('time');
  });

  test('startOfDay is midnight, and timeBucket puts a session in its bucket', () => {
    expect(startOfDay(NOW)).toBe(new Date(2026, 5, 15).getTime());
    expect(startOfDay(new Date(NOW))).toBe(new Date(2026, 5, 15).getTime());
    const today = startOfDay(NOW);
    const bucket = (t: number): string => timeBucket(session('s', t), NOW);
    expect([bucket(today), bucket(today - 1), bucket(today - DAY), bucket(today - DAY - 1), bucket(today - 6 * DAY), bucket(today - 6 * DAY - 1), bucket(today - 29 * DAY), bucket(today - 29 * DAY - 1)]).toEqual(['today', 'yesterday', 'yesterday', 'week', 'week', 'month', 'month', 'older']);
  });
});

describe('groupSessions', () => {
  const today = startOfDay(NOW);

  test('by time: now, then the day buckets, the pinned ones first in their own order and the archived ones left out', () => {
    const sessions = [
      session('live', today, { live: true }),
      session('t1', today + 5),
      session('y1', today - 1),
      session('w1', today - 3 * DAY),
      session('m1', today - 10 * DAY),
      session('o1', today - 60 * DAY),
      session('arch', today, { archived: true }),
      session('pinB', 1, { starred: true, pinRank: 2 }),
      session('pinA', 1, { starred: true, pinRank: 1 }),
    ];
    env.projectSessionsAll.mockReturnValue(sessions);
    env.sessionState.mockImplementation((s: { live?: boolean }) => (s.live ? 'running' : ''));
    const groups = groupSessions(project(), 'time');
    expect(groups.map((g) => g.key)).toEqual(['pinned', 'now', 'today', 'yesterday', 'week', 'month', 'older']);
    expect(ids(must(groups[0]).sessions)).toEqual(['pinA', 'pinB']);
    expect(must(groups[0])).toMatchObject({ unlimited: true, ordered: true });
    expect(must(groups[1]).unlimited).toBe(true);
  });

  test('those set aside, pinned or not, are in the last group whatever the grouping, and leave the page they are split in', () => {
    const sessions = [session('a', today, { trackId: 't1' }), session('pin', today, { starred: true }), session('b', today), session('arch', today, { archived: true }), session('c', today - DAY)];
    env.projectSessionsAll.mockReturnValue(sessions);
    sessionsLater.set({ isOn: true, bySession: Object.fromEntries(['a', 'pin', 'arch'].map((id, i) => [id, { until: `2027-01-0${9 - i}T09:00:00.000Z`, note: '' }])) });
    const listed = (mode: string, p = project()) => groupSessions(p, mode).map((g) => [g.key, ids(g.sessions)]);
    expect(listed('time')).toEqual([
      ['today', ['b']],
      ['yesterday', ['c']],
      ['later', ['pin', 'a']],
    ]);
    expect(listed('state')).toEqual([
      ['idle', ['b', 'c']],
      ['later', ['pin', 'a']],
    ]);
    expect(listed('track', project({ sessions: sessions.slice(1), tracks: [{ id: 't1', name: 'One', sessions: sessions.slice(0, 1) }] }))).toEqual([
      ['t1', []],
      ['general', ['b', 'c']],
      ['later', ['pin', 'a']],
    ]);
  });

  test('by state: the groups that have sessions, in the order of need', () => {
    env.projectSessionsAll.mockReturnValue([session('a'), session('b'), session('c')]);
    env.sessionState.mockImplementation((s: { sessionId: string }) => ({ a: 'attention', b: 'running', c: '' })[s.sessionId]);
    expect(groupSessions(project(), 'state').map((g) => [g.key, ids(g.sessions)])).toEqual([
      ['attention', ['a']],
      ['running', ['b']],
      ['idle', ['c']],
    ]);
    env.projectSessionsAll.mockReturnValue([session('c')]);
    expect(groupSessions(project(), 'state').map((g) => g.key)).toEqual(['idle']);
  });

  test('by next step: what each does now, then its pull requests', () => {
    const pr = (state: 'OPEN' | 'MERGED') => [{ url: 'https://github.com/o/shop/pull/1', repo: 'o/shop', number: 1, title: '', isDraft: false, review: null, checks: null, state, readAt: 1 }];
    sessionPullRequests.set({ a: pr('OPEN'), d: pr('OPEN'), e: pr('MERGED') });
    env.projectSessionsAll.mockReturnValue(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => session(id)));
    env.groupState.mockImplementation(([s]: { sessionId: string }[]) => ({ a: 'attention', b: 'running', c: 'subagent', d: 'ready', e: 'idle', f: '', g: 'awaiting' })[must(s).sessionId]);
    const groups = groupSessions(project(), 'next');
    expect(groups.map((g) => [g.title, ids(g.sessions)])).toEqual([
      ['Needs you', ['a']],
      ['Working', ['b', 'c']],
      ['Awaiting', ['g']],
      ['In review', ['d']],
      ['Done', ['e']],
      ['Idle', ['f']],
    ]);
    expect(groups.map((g) => g.color)).toEqual(['#f0b060', '#59d46d', undefined, undefined, undefined, undefined]);
    sessionPullRequests.set({});
  });

  test('by launcher: in the order of the newest session, the "others" group last', () => {
    env.currentLaunchIndex.mockReturnValue('index');
    env.launchGroupOf.mockImplementation((s: { sessionId: string }) => (s.sessionId.startsWith('o') ? { key: 'others', label: 'Others', last: true } : { key: s.sessionId.slice(0, 1), label: s.sessionId.slice(0, 1).toUpperCase() }));
    env.projectSessionsAll.mockReturnValue([session('o1', 9), session('a1', 8), session('b1', 7), session('a2', 6)]);
    const groups = groupSessions(project(), 'launcher');
    expect(groups.map((g) => g.title)).toEqual(['A', 'B', 'Others']);
    expect(ids(must(groups[0]).sessions)).toEqual(['a1', 'a2']);
    expect(env.launchGroupOf).toHaveBeenCalledWith(expect.anything(), 'index');
    env.projectSessionsAll.mockReturnValue([session('a1', 8)]);
    expect(groupSessions(project(), 'launcher').map((g) => g.key)).toEqual(['a']);
  });

  test('by track: a group for each track, then General when the project has sessions of its own', () => {
    const tracks = unchecked<PTrack[]>([
      { id: 't1', name: 'One', status: 'done', sessions: [session('x', 1)] },
      { id: 't2', name: 'Two' },
    ]);
    const mine = project({ tracks, sessions: [session('g', 1)] });
    const groups = groupSessions(mine, 'track');
    expect(groups.map((g) => [g.key, g.title, g.plus, g.done])).toEqual([
      ['t1', 'One', true, true],
      ['t2', 'Two', true, false],
      ['general', 'General', true, undefined],
    ]);
    expect(ids(must(groups[0]).sessions)).toEqual(['x']);
    expect(must(groups[1]).sessions).toEqual([]);
    expect(must(groups[0]).color).toBe('red');
  });

  test('by track: General alone for a project with no tracks, and nothing extra for one whose General is empty', () => {
    expect(groupSessions(project({ tracks: undefined }), 'track').map((g) => g.key)).toEqual(['general']);
    const tracks = unchecked<PTrack[]>([{ id: 't1', name: 'One' }]);
    expect(groupSessions(project({ tracks }), 'track').map((g) => g.key)).toEqual(['t1']);
  });
});
