// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// drawers-model.ts: what a project's drawer lists: the sessions a search finds, the sessions no project claims, the groups of a drawer
// (by time, track, state or launcher, the pinned ones first), and the small rules around them.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { env: spyBag('archivedCounts', 'cachedAllProjects', 'cachedProjectTreeAll', 'cachedProjects', 'currentLaunchIndex', 'fileContent', 'isPathInside', 'launchGroupOf', 'pathBasename', 'projectForSession', 'projectSessionsAll', 'projectsUi', 'searchExcluded', 'searchMatchIds', 'sessionEventTime', 'sessionMaxAgeDays', 'sessionState', 'showArchived', 'trackColors') };
});

vi.mock('./list-env', () => ({ E: bags.env }));

import {
  groupSessions, otherFolderOpen, otherSessionsOpen, paneGroupMode, projectDrawerOpen, projectDrawerStats, projectSearchMatches,
  sessionsWithoutProject, startOfDay, timeBucket, trackCwdLabel,
} from './drawers-model';
import type { PProject, PSession, PTrack } from './types';

const { env } = bags;
const DAY = 86_400_000;
const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
const session = (sessionId: string, t = 0, extra: Record<string, unknown> = {}): PSession => ({ sessionId, t, ...extra });
const ids = (sessions: PSession[]): string[] => sessions.map(s => s.sessionId);
const project = (extra: Record<string, unknown> = {}): PProject => ({ id: 'p1', root: '/demo/p', sessions: [], tracks: [], ...extra }) as unknown as PProject;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  env.searchMatchIds = null as never;
  env.showArchived = false as never;
  env.projectsUi = { searchDrawerOverride: new Map(), expandedProjects: {}, otherOpen: false, otherFolders: {}, groupMode: 'time' } as never;
  env.sessionEventTime.mockImplementation((s: { t: number } | undefined) => s?.t ?? 0);
  env.projectSessionsAll.mockImplementation((p: { sessions: PSession[] }) => p.sessions);
  env.projectForSession.mockReturnValue(null);
  env.sessionState.mockReturnValue('');
  env.trackColors.mockReturnValue({ fg: 'red' });
  env.searchExcluded = { sessions: new Set(), projects: new Set() } as never;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('projectSearchMatches', () => {
  test('is nothing while no search runs', () => {
    expect(projectSearchMatches(project())).toEqual([]);
  });

  test('is the matching sessions of the project, from its full copy in the tree, the newest first', () => {
    env.searchMatchIds = new Set(['a', 'c']) as never;
    env.cachedProjectTreeAll = { projects: [project({ sessions: [session('a', 1), session('b', 9), session('c', 5)] })] } as never;
    expect(ids(projectSearchMatches(project()))).toEqual(['c', 'a']);
  });

  test('falls back to the project itself when the full tree has no copy of it, or no tree at all', () => {
    env.searchMatchIds = new Set(['a']) as never;
    const mine = project({ sessions: [session('a', 1)] });
    env.cachedProjectTreeAll = { projects: [project({ id: 'other' })] } as never;
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
    env.cachedProjectTreeAll = {} as never;
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
    env.cachedProjectTreeAll = null as never;
    expect(ids(projectSearchMatches(mine))).toEqual(['a']);
  });
});

describe('projectDrawerOpen and projectDrawerStats', () => {
  test('a drawer is open by its chevron, and during a search only by an override of that search', () => {
    expect(projectDrawerOpen(project())).toBe(false);
    (env.projectsUi as unknown as { expandedProjects: Record<string, boolean> }).expandedProjects.p1 = true;
    expect(projectDrawerOpen(project())).toBe(true);
    env.searchMatchIds = new Set() as never;
    expect(projectDrawerOpen(project())).toBe(false);
    (env.projectsUi as unknown as { searchDrawerOverride: Map<string, boolean> }).searchDrawerOverride.set('p1', true);
    expect(projectDrawerOpen(project())).toBe(true);
  });

  test('the counts of a row are the plan phases done, the open todos and what the archive holds', () => {
    env.fileContent.mockImplementation((_project: unknown, name: string) => (name === 'plan-tracker.md'
      ? '## [x] One\n- [x] a\n\n## Two\n- [ ] b\n'
      : '- [ ] open\n- [x] done\n'));
    env.archivedCounts.mockReturnValue({ phases: 2, phasesDone: 1, todos: 3, todosDone: 1 });
    const stats = projectDrawerStats(project());
    expect([stats.planTotal, stats.todosOpen, stats.todosTotal]).toEqual([4, 1, 5]);
    expect(stats.planDone).toBeGreaterThanOrEqual(1);
  });
});

describe('sessionsWithoutProject', () => {
  const folder = (projectPath: string, sessions?: PSession[]): { projectPath: string; sessions?: PSession[] } => (sessions === undefined ? { projectPath } : { projectPath, sessions });

  test('lists each folder with the sessions no project claims, the folder of the newest session first', () => {
    env.cachedProjects = [folder('/a', [session('a1', 1), session('a2', 2)]), folder('/b', [session('b1', 9)]), folder('/c', [session('c1', 5)]), folder('/d'), folder('/e', [])] as never;
    env.projectForSession.mockImplementation((s: { sessionId: string }) => (s.sessionId === 'c1' ? { project: {} } : null));
    const groups = sessionsWithoutProject();
    expect(groups.map(g => g.folder.projectPath)).toEqual(['/b', '/a']);
    expect(ids(must(groups[1]).sessions)).toEqual(['a2', 'a1']);
  });

  test('reads the folders with the archived ones when they show, and has none when there are no folders', () => {
    env.cachedProjects = [folder('/a', [session('a1')])] as never;
    env.cachedAllProjects = [folder('/z', [session('z1')])] as never;
    expect(sessionsWithoutProject().map(g => g.folder.projectPath)).toEqual(['/a']);
    env.showArchived = true as never;
    expect(sessionsWithoutProject().map(g => g.folder.projectPath)).toEqual(['/z']);
    env.cachedAllProjects = undefined as never;
    expect(sessionsWithoutProject()).toEqual([]);
  });

  test('a search keeps the sessions it found that are not left out of it', () => {
    env.searchMatchIds = new Set(['a1', 'a2']) as never;
    env.searchExcluded = { sessions: new Set(['a2']), projects: new Set() } as never;
    env.cachedAllProjects = [folder('/a', [session('a1'), session('a2'), session('a3')])] as never;
    expect(sessionsWithoutProject().flatMap(g => ids(g.sessions))).toEqual(['a1']);
  });
});

describe('the "No project" drawer', () => {
  test('is open by its own toggle, or by a search unless that search closed it', () => {
    expect(otherSessionsOpen()).toBe(false);
    (env.projectsUi as unknown as { otherOpen: boolean }).otherOpen = true;
    expect(otherSessionsOpen()).toBe(true);
    env.searchMatchIds = new Set() as never;
    expect(otherSessionsOpen()).toBe(true);
    (env.projectsUi as unknown as { searchDrawerOverride: Map<string, boolean> }).searchDrawerOverride.set('other', false);
    expect(otherSessionsOpen()).toBe(false);
  });

  test('a folder is open when the search is, when the user chose it, or while its newest session is recent', () => {
    env.sessionMaxAgeDays = 3 as never;
    const folder = { projectPath: '/a' } as never;
    expect(otherFolderOpen(folder, [session('a', NOW - DAY)])).toBe(true);
    expect(otherFolderOpen(folder, [session('a', NOW - 4 * DAY)])).toBe(false);
    expect(otherFolderOpen(folder, [session('a', 0)])).toBe(true);
    (env.projectsUi as unknown as { otherFolders: Record<string, boolean> }).otherFolders['/a'] = false;
    expect(otherFolderOpen(folder, [session('a', NOW)])).toBe(false);
    env.searchMatchIds = new Set() as never;
    expect(otherFolderOpen(folder, [session('a', 1)])).toBe(true);
  });
});

describe('small rules', () => {
  test('trackCwdLabel says where a track works', () => {
    env.isPathInside.mockImplementation((path: string, root: string) => path.startsWith(root));
    env.pathBasename.mockImplementation((path: string) => path.split('/').pop());
    expect(trackCwdLabel(project(), null)).toBe('');
    expect(trackCwdLabel(project(), { id: 't' } as PTrack)).toBe('');
    expect(trackCwdLabel(project(), { cwd: '/elsewhere/repo' } as PTrack)).toBe('repo');
    expect(trackCwdLabel(project(), { cwd: '/demo/p' } as PTrack)).toBe('project folder');
    expect(trackCwdLabel(project(), { cwd: '/demo/p/sub/dir' } as PTrack)).toBe('sub/dir');
  });

  test('paneGroupMode is the chosen grouping, or time when it is none of the four', () => {
    const ui = env.projectsUi as unknown as { groupMode: string };
    for (const mode of ['time', 'track', 'state', 'launcher']) {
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
    expect([bucket(today), bucket(today - 1), bucket(today - DAY), bucket(today - DAY - 1), bucket(today - 6 * DAY), bucket(today - 6 * DAY - 1), bucket(today - 29 * DAY), bucket(today - 29 * DAY - 1)])
      .toEqual(['today', 'yesterday', 'yesterday', 'week', 'week', 'month', 'month', 'older']);
  });
});

describe('groupSessions', () => {
  const today = startOfDay(NOW);

  test('by time: now, then the day buckets, the pinned ones first in their own order and the archived ones left out', () => {
    const sessions = [
      session('live', today, { live: true }), session('t1', today + 5), session('y1', today - 1), session('w1', today - 3 * DAY), session('m1', today - 10 * DAY),
      session('o1', today - 60 * DAY), session('arch', today, { archived: true }),
      session('pinB', 1, { starred: true, pinRank: 2 }), session('pinA', 1, { starred: true, pinRank: 1 }),
    ];
    env.projectSessionsAll.mockReturnValue(sessions);
    env.sessionState.mockImplementation((s: { live?: boolean }) => (s.live ? 'running' : ''));
    const groups = groupSessions(project(), 'time');
    expect(groups.map(g => g.key)).toEqual(['pinned', 'now', 'today', 'yesterday', 'week', 'month', 'older']);
    expect(ids(must(groups[0]).sessions)).toEqual(['pinA', 'pinB']);
    expect(must(groups[0])).toMatchObject({ unlimited: true, ordered: true });
    expect(must(groups[1]).unlimited).toBe(true);
  });

  test('by state: the groups that have sessions, in the order of need', () => {
    env.projectSessionsAll.mockReturnValue([session('a'), session('b'), session('c')]);
    env.sessionState.mockImplementation((s: { sessionId: string }) => ({ a: 'attention', b: 'running', c: '' })[s.sessionId]);
    expect(groupSessions(project(), 'state').map(g => [g.key, ids(g.sessions)])).toEqual([['attention', ['a']], ['running', ['b']], ['idle', ['c']]]);
    env.projectSessionsAll.mockReturnValue([session('c')]);
    expect(groupSessions(project(), 'state').map(g => g.key)).toEqual(['idle']);
  });

  test('by launcher: in the order of the newest session, the "others" group last', () => {
    env.currentLaunchIndex.mockReturnValue('index');
    env.launchGroupOf.mockImplementation((s: { sessionId: string }) => (s.sessionId.startsWith('o')
      ? { key: 'others', label: 'Others', last: true }
      : { key: s.sessionId.slice(0, 1), label: s.sessionId.slice(0, 1).toUpperCase() }));
    env.projectSessionsAll.mockReturnValue([session('o1', 9), session('a1', 8), session('b1', 7), session('a2', 6)]);
    const groups = groupSessions(project(), 'launcher');
    expect(groups.map(g => g.title)).toEqual(['A', 'B', 'Others']);
    expect(ids(must(groups[0]).sessions)).toEqual(['a1', 'a2']);
    expect(env.launchGroupOf).toHaveBeenCalledWith(expect.anything(), 'index');
    env.projectSessionsAll.mockReturnValue([session('a1', 8)]);
    expect(groupSessions(project(), 'launcher').map(g => g.key)).toEqual(['a']);
  });

  test('by track: a group for each track, then General when the project has sessions of its own', () => {
    const tracks = [{ id: 't1', name: 'One', status: 'done', sessions: [session('x', 1)] }, { id: 't2', name: 'Two' }] as unknown as PTrack[];
    const mine = project({ tracks, sessions: [session('g', 1)] });
    const groups = groupSessions(mine, 'track');
    expect(groups.map(g => [g.key, g.title, g.plus, g.done])).toEqual([['t1', 'One', true, true], ['t2', 'Two', true, false], ['general', 'General', true, undefined]]);
    expect(ids(must(groups[0]).sessions)).toEqual(['x']);
    expect(must(groups[1]).sessions).toEqual([]);
    expect(must(groups[0]).color).toBe('red');
  });

  test('by track: General alone for a project with no tracks, and nothing extra for one whose General is empty', () => {
    expect(groupSessions(project({ tracks: undefined }), 'track').map(g => g.key)).toEqual(['general']);
    const tracks = [{ id: 't1', name: 'One' }] as unknown as PTrack[];
    expect(groupSessions(project({ tracks }), 'track').map(g => g.key)).toEqual(['t1']);
  });
});
