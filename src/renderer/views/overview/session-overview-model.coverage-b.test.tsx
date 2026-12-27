// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model (session-overview-model.ts), second part: buildOverview, which sessions become cards, how
// they are filtered, grouped, kept in place, counted by slug and cut to the limits, and overviewPlaces.
// Run: npx vitest run src/renderer/views/overview/session-overview-model.coverage-b.test.tsx
import { describe, expect, test } from 'vitest';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import type { Place, SessionFilters, SessionView } from '../../../../shared/src/session-view-model';
import { buildOverview, overviewDefaults, overviewPlaces } from './session-overview-model';
import type { OverviewCard, OverviewContext, OverviewPrefs, OverviewResult } from './session-overview-model';

const NOW = new Date(2026, 5, 15, 10, 0).getTime();
const DAY = 86400000;

interface Sess {
  sessionId: string;
  modified: string;
  projectPath: string;
  slug?: string | null;
  starred?: number;
  archived?: number;
  runtime?: string;
  type?: string;
  project?: { id: string; name: string };
}
const session = (id: string, days = 1, extra: Partial<Sess> = {}): Sess => ({ sessionId: id, modified: new Date(NOW - days * DAY).toISOString(), projectPath: '/Users/demo/app', ...extra });

type CtxPatch = Partial<OverviewContext<Sess>> & { running?: string[]; needing?: string[]; open?: string[] | 'all' };
const ctx = ({ running = [], needing = [], open = 'all', ...rest }: CtxPatch = {}): OverviewContext<Sess> => ({
  isOpen: (id) => open === 'all' || open.includes(id),
  isRunning: (id) => running.includes(id) || needing.includes(id),
  needsInput: (id) => needing.includes(id),
  isBusy: () => false,
  isResponseReady: () => false,
  timeOf: (s) => Date.parse(s.modified),
  folderOf: (s) => ({ key: s.projectPath, label: s.projectPath.split('/').pop() ?? '' }),
  projectOf: (s) => s.project ?? null,
  launchGroupOf: () => ({ key: 'you', label: 'Started by you' }),
  now: NOW,
  visibleCount: 10,
  maxAgeDays: 30,
  ...rest,
});

interface PrefsPatch {
  includeClosed?: boolean;
  showArchived?: boolean;
  filters?: Partial<SessionFilters>;
  sort?: Partial<SessionView['sort']>;
  group?: Partial<OverviewPrefs['group']>;
}
const prefs = (patch: PrefsPatch = {}): OverviewPrefs => {
  const base = overviewDefaults();
  return {
    ...base,
    includeClosed: patch.includeClosed ?? base.includeClosed,
    showArchived: patch.showArchived ?? base.showArchived,
    filters: { ...base.filters, ...patch.filters },
    sort: { ...base.sort, ...patch.sort },
    group: { ...base.group, ...patch.group },
  };
};
const build = (sessions: Sess[], patch?: PrefsPatch, context?: CtxPatch): OverviewResult<Sess> => buildOverview(sessions, prefs(patch), ctx(context));
const ids = (result: OverviewResult<Sess>): string[] => result.groups.flatMap((group) => group.cards.map((card) => card.id));
const first = (result: OverviewResult<Sess>) => must(result.groups.at(0));

describe('which sessions are cards', () => {
  const sessions = [session('open'), session('closed'), session('old', 1, { archived: 1 })];

  test('only open ones, unless closed are included or a search is on', () => {
    const open = { open: ['open'] };
    expect(ids(build(sessions, {}, open))).toEqual(['open']);
    expect(ids(build(sessions, { includeClosed: true }, open)).sort((a, b) => a.localeCompare(b))).toEqual(['closed', 'open']);
    expect(ids(build(sessions, { includeClosed: true, showArchived: true }, open)).sort((a, b) => a.localeCompare(b))).toEqual(['closed', 'old', 'open']);
    expect(ids(build(sessions, { showArchived: true }, open))).toEqual(['open']);
    expect(ids(build(sessions, {}, { ...open, searchIds: new Set(['closed', 'old']) })).sort((a, b) => a.localeCompare(b))).toEqual(['closed', 'old']);
    expect(ids(build(sessions, {}, { ...open, searchIds: new Set() }))).toEqual([]);
  });

  test('a session left out or excluded stays out in every case', () => {
    const open = { open: ['open'] };
    expect(ids(build(sessions, { includeClosed: true }, { ...open, leftOut: new Set(['open']) }))).toEqual(['closed']);
    expect(ids(build(sessions, { includeClosed: true }, { ...open, excludeIds: new Set(['closed']) }))).toEqual(['open']);
  });

  test('status, pinned, CLI, period and place filters combine', () => {
    const list = [
      session('a', 0.1, { runtime: 'claude', starred: 1 }),
      session('b', 0.1, { runtime: 'codex' }),
      session('c', 0.1, { runtime: 'claude', type: 'terminal' }),
      session('d', 5, { runtime: 'claude', projectPath: '/Users/demo/lib' }),
      session('e', 0.1, { runtime: 'opencode', project: { id: 'p1', name: 'Demo' } }),
    ];
    const running = { running: ['a', 'b', 'c', 'e'] };
    const filtered = (filters: Partial<SessionFilters>): string[] => ids(build(list, { filters }, running)).sort((a, b) => a.localeCompare(b));
    expect(filtered({})).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(filtered({ status: 'running' })).toEqual(['a', 'b', 'c', 'e']);
    expect(filtered({ pinned: 'pinned' })).toEqual(['a']);
    expect(filtered({ clis: ['claude'] })).toEqual(['a', 'd']);
    expect(filtered({ clis: ['terminal', 'codex'] })).toEqual(['b', 'c']);
    expect(filtered({ period: 'today' })).toEqual(['a', 'b', 'c', 'e']);
    const folder: Place = { kind: 'folder', path: '/Users/demo/lib' };
    expect(filtered({ place: folder })).toEqual(['d']);
    expect(filtered({ place: { kind: 'project', id: 'p1' } })).toEqual(['e']);
    const result = build(list, {}, running);
    expect([result.total, result.running]).toEqual([5, 4]);
  });

  test('in a project there is no project to group by, and a folder filter of another project is dropped', () => {
    const list = [session('a'), session('b', 2, { projectPath: '/Users/demo/lib' })];
    expect(build(list, { group: { by: 'project' } }, { inProject: true }).groups).toHaveLength(1);
    const place = (path: string): PrefsPatch => ({ filters: { place: { kind: 'folder', path } } });
    expect(ids(build(list, place('/elsewhere'), { inProject: true })).sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
    expect(ids(build(list, place('/Users/demo/lib'), { inProject: true }))).toEqual(['b']);
    expect(ids(build(list, place('/elsewhere')))).toEqual([]);
  });
});

describe('groups', () => {
  const list = [
    session('a', 0.1, { projectPath: '/Users/demo/zeta', runtime: 'codex', starred: 1, project: { id: 'p2', name: 'Beta' } }),
    session('b', 0.6, { projectPath: '/Users/demo/alpha', runtime: 'claude' }),
    session('c', 40, { projectPath: '/Users/demo/zeta', runtime: 'claude', type: 'terminal', project: { id: 'p1', name: 'Alpha' } }),
  ];
  const states = { running: ['a'], needing: ['c'] };
  const by = (groupBy: OverviewPrefs['group']['by'], context: CtxPatch = {}): OverviewResult<Sess> => build(list, { group: { by: groupBy } }, { ...states, ...context });
  const labels = (result: OverviewResult<Sess>): string[] => result.groups.map((g) => g.label);

  test('each grouping gives the agreed groups in the agreed order', () => {
    const none = by('none');
    expect([none.groups.length, first(none).kind, ids(none)]).toEqual([1, 'none', ['a', 'b', 'c']]);
    const folders = by('folder');
    expect(folders.groups.map((g) => g.key)).toEqual(['/Users/demo/zeta', '/Users/demo/alpha']);
    expect(first(folders)).toMatchObject({ kind: 'folder', path: '/Users/demo/zeta' });
    expect(labels(by('project'))).toEqual(['Beta', 'Alpha', 'No project']);
    expect(labels(by('cli'))).toEqual(['Codex', 'Claude Code', 'Terminal']);
    expect(labels(by('kind'))).toEqual(['Agent', 'Terminal']);
    expect(labels(by('pinned'))).toEqual(['Pinned', 'Others']);
    expect(labels(by('status'))).toEqual(['Needs input', 'Idle', 'Not running']);
    expect(labels(by('period'))).toEqual(['Today', 'Yesterday', 'Older']);
    expect(build([]).groups).toEqual([]);
  });

  test('groups ordered by their first card keep their places until a re-sort, the one without a project staying last', () => {
    const kept = (previousGroups: string[], resort = false): string[] => by('folder', { previousGroups, resort }).groups.map((g) => g.key);
    expect(kept([])).toEqual(['/Users/demo/zeta', '/Users/demo/alpha']);
    expect(kept(['/Users/demo/alpha', '/Users/demo/zeta'])).toEqual(['/Users/demo/alpha', '/Users/demo/zeta']);
    // A group the last render did not have is new and goes on top.
    expect(kept(['/Users/demo/alpha'])).toEqual(['/Users/demo/zeta', '/Users/demo/alpha']);
    expect(kept(['/Users/demo/alpha', '/Users/demo/zeta'], true)).toEqual(['/Users/demo/zeta', '/Users/demo/alpha']);
    const projects = by('project', { previousGroups: ['__none__', 'p1', 'p2'] });
    expect(labels(projects).at(-1)).toBe('No project');
    expect(by('period', { previousGroups: ['older', 'today'] }).groups.map((g) => g.key)).toEqual(['today', 'yesterday', 'older']);
  });

  test('Launched by: a launcher with the sessions it started, those of a launcher in another group, and the others last', () => {
    const sessions = [session('p', 3), session('c1', 1), session('c2', 4), session('g', 2), session('alone', 0)];
    const launcher: Record<string, { key: string; label: string; last?: boolean }> = {
      p: { key: 'p', label: 'Fix parser and the sessions it started' },
      c2: { key: 'p', label: 'Fix parser and the sessions it started' },
      c1: { key: 'p', label: 'Fix parser and the sessions it started' },
      g: { key: 'c1', label: 'Started by Write the tests' },
      alone: { key: 'none', label: 'Not started by a session', last: true },
    };
    const launchGroupOf = (s: Sess) => must(launcher[s.sessionId]);
    const result = build(sessions, { group: { by: 'launcher' } }, { launchGroupOf });
    expect(result.groups.map((g) => g.key)).toEqual(['p', 'c1', 'none']);
    const again = build(sessions, { group: { by: 'launcher' } }, { launchGroupOf, previousGroups: ['none', 'c1', 'p'] });
    expect(again.groups.map((g) => g.key)).toEqual(['c1', 'p', 'none']);
  });
});

describe('cards keep their places', () => {
  const key = '__all__';
  const order = (list: Sess[], context: CtxPatch = {}): string[] => ids(build(list, {}, context));

  test('until a re-sort, new ones going on top', () => {
    const list = [session('a', 3), session('b', 2), session('c', 1)];
    expect(order(list)).toEqual(['c', 'b', 'a']);
    const later = [session('a', 0.1), session('b', 2), session('c', 1), session('d', 0.5)];
    const previousOrder = new Map([[key, ['c', 'b', 'a']]]);
    expect(order(later, { previousOrder })).toEqual(['d', 'c', 'b', 'a']);
    expect(order(later, { previousOrder, resort: true })).toEqual(['a', 'd', 'c', 'b']);
  });

  test('a session just started goes on top whatever place an earlier render gave it', () => {
    const list = [session('a', 3), session('b', 2), session('n', 1)];
    const previousOrder = new Map([[key, ['n', 'a', 'b']]]);
    expect(order(list, { previousOrder })).toEqual(['n', 'a', 'b']);
    expect(order(list, { previousOrder, newIds: new Set(['n']) })).toEqual(['n', 'a', 'b']);
    expect(order(list, { previousOrder: new Map([[key, ['a', 'n', 'b']]]), newIds: new Set(['n']) })[0]).toBe('n');
    expect(order(list, { previousOrder, newIds: new Set() })).toEqual(['n', 'a', 'b']);
  });

  test('the places of a render list each card, its earlier sessions and the ones held back', () => {
    const result = build([session('live', 0.1), session('c1', 1, { slug: 's' }), session('c2', 2, { slug: 's' }), session('old', 40)], { includeClosed: true }, { open: ['live'], visibleCount: 1 });
    const places = overviewPlaces(result.groups);
    const all = must(places.get(key));
    expect(all).toEqual(expect.arrayContaining(['live', 'c1', 'c2', 'old']));
    expect(all.indexOf('c2')).toBe(all.indexOf('c1') + 1);
    expect(overviewPlaces([{ key: 'g', label: 'g', kind: 'other', cards: [], older: [] }]).get('g')).toEqual([]);
    // A card from before earlier sessions were listed has no list of them.
    const bare = partly<OverviewCard>({ id: 'bare' });
    expect(overviewPlaces([{ key: 'g', label: 'g', kind: 'other', cards: [bare], older: [] }]).get('g')).toEqual(['bare']);
  });
});

describe('slugs, truncation and cards', () => {
  test('closed sessions sharing a slug show the latest, with the earlier ones counted and listed newest first', () => {
    const list = [session('a', 5, { slug: 's' }), session('b', 1, { slug: 's' }), session('c', 3, { slug: 's' }), session('d', 2, { slug: null }), session('live', 4, { slug: 's' })];
    const result = build(list, { includeClosed: true }, { open: ['live'] });
    expect(ids(result).sort((a, b) => a.localeCompare(b))).toEqual(['b', 'd', 'live']);
    const latest = must(first(result).cards.find((card) => card.id === 'b'));
    expect([latest.earlier, latest.earlierIds]).toEqual([2, ['c', 'a']]);
    expect(result.total).toBe(5);
  });

  test('closed cards are cut to the limits per group, open ones never, and a search, a filter or an expanded group shows all', () => {
    const closed = Array.from({ length: 5 }, (_, i) => session(`k${i}`, i + 1));
    const list = [session('live', 0.1), ...closed, session('ancient', 90)];
    const cut = build(list, { includeClosed: true }, { open: ['live'], visibleCount: 2 });
    expect(ids(cut)).toEqual(expect.arrayContaining(['live', 'k0']));
    expect(first(cut).older.length).toBeGreaterThan(0);
    expect(ids(cut)).not.toContain('ancient');
    expect(ids(build(list, { includeClosed: true }, { open: ['live'], visibleCount: 2, expanded: new Set(['__all__']) }))).toHaveLength(7);
    expect(ids(build(list, { includeClosed: true }, { open: ['live'], visibleCount: 2, searchIds: new Set(list.map((s) => s.sessionId)) }))).toHaveLength(7);
    expect(ids(build(list, { includeClosed: true, filters: { period: '30d' } }, { open: ['live'], visibleCount: 2 }))).toHaveLength(6);
    expect(ids(build(closed, { includeClosed: true }, { open: [], visibleCount: 2 }))).toHaveLength(2);
  });

  test('a card says what it is', () => {
    const list = [session('a', 0.2, { starred: 1 })];
    const card = must(first(build(list, {}, { running: ['a'] })).cards.at(0));
    expect(card).toMatchObject({ id: 'a', live: true, state: 'idle', pinned: true, running: true, earlier: 0, earlierIds: [], sortTime: Date.parse(must(list.at(0)).modified) });
    const closed = must(first(build(list, { includeClosed: true }, { open: [] })).cards.at(0));
    expect([closed.live, closed.state]).toEqual([false, 'stopped']);
  });
});
