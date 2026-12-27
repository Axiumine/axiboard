// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model (session-overview-model.ts) on its own, first part: the constants, the saved choices (their
// normalizing, loading, saving and one-time migration), periods, live states, card order, geometry, pages and the page
// lifecycle. test/session-overview-model.direct-*.test.js pins the same behaviour under node:test; this file is what
// the renderer's coverage counts (functions and branches of a source file come from the vitest run only).
// Run: npx vitest run src/renderer/views/overview/session-overview-model.coverage-a.test.tsx
import { describe, expect, test, vi } from 'vitest';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import type { SessionView } from '../../../../shared/src/session-view-model';
import type { OverviewCard, OverviewLayout, OverviewPrefs, OverviewStorage } from './session-overview-model';
import {
  OVERVIEW_DAY_MS,
  OVERVIEW_LAYOUTS,
  OVERVIEW_LIMITS,
  OVERVIEW_PREFS_KEY,
  OVERVIEW_PROJECT_PREFS_KEY,
  createOverviewLifecycle,
  layoutGeometry,
  liveStateOf,
  loadOverviewPrefs,
  normalizeOverviewPrefs,
  orderCards,
  overviewClamp,
  overviewCliOf,
  overviewConstant,
  overviewDefaults,
  overviewFiltersActive,
  overviewLazyNames,
  overviewModelPage,
  pageSlice,
  passesPeriod,
  periodOf,
  saveOverviewPrefs,
} from './session-overview-model';

const memory = (initial: Record<string, string> = {}): OverviewStorage & { store: Map<string, string> } => {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
};
const throwing: OverviewStorage = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  },
};

describe('the constants', () => {
  test('are made from the shared model when first read, and kept', () => {
    expect(overviewLazyNames).toEqual(['OVERVIEW_CLIS', 'OVERVIEW_CLI_LABELS', 'OVERVIEW_SORTS', 'OVERVIEW_GROUPS', 'OVERVIEW_PERIODS', 'OVERVIEW_PERIOD_BUCKETS', 'OVERVIEW_STATUS_BUCKETS', 'OVERVIEW_DEFAULTS', 'OVERVIEW_ALL_KEY']);
    expect(overviewConstant('OVERVIEW_CLIS')).toBe(SessionViewModel.CLIS);
    expect(overviewConstant('OVERVIEW_CLI_LABELS')).toBe(SessionViewModel.CLI_LABELS);
    expect(overviewConstant('OVERVIEW_SORTS')).toBe(SessionViewModel.SORTS);
    expect(overviewConstant('OVERVIEW_GROUPS')).toBe(SessionViewModel.GROUPS);
    expect(overviewConstant('OVERVIEW_PERIODS')).toBe(SessionViewModel.PERIODS);
    expect(overviewConstant('OVERVIEW_PERIOD_BUCKETS')).toBe(SessionViewModel.PERIOD_BUCKETS);
    expect(overviewConstant('OVERVIEW_STATUS_BUCKETS')).toBe(SessionViewModel.STATUS_BUCKETS);
    expect(overviewConstant('OVERVIEW_ALL_KEY')).toBe('__all__');
    expect(overviewConstant('OVERVIEW_DEFAULTS')).toBe(overviewConstant('OVERVIEW_DEFAULTS'));
  });

  test("the page's own are the agreed ones", () => {
    expect(OVERVIEW_PREFS_KEY).toBe('overview.prefs.v1');
    expect(OVERVIEW_PROJECT_PREFS_KEY).toBe('overview.prefs.project.v1');
    expect(OVERVIEW_DAY_MS).toBe(86400000);
    expect(OVERVIEW_LAYOUTS.map(([value]) => value)).toEqual(['grid-fit', 'grid-down', 'grid-across', 'rows', 'columns']);
    expect(OVERVIEW_LIMITS.cols).toEqual([1, 8]);
  });

  test('overviewModelPage publishes the functions and the table the calls between them go through', () => {
    expect(overviewModelPage.published.buildOverview).toBeTypeOf('function');
    expect(overviewModelPage.calls.overviewClamp).toBe(overviewClamp);
  });

  test('the defaults are a fresh copy each time', () => {
    const a = overviewDefaults();
    const b = overviewDefaults();
    expect(a).toEqual(overviewConstant('OVERVIEW_DEFAULTS'));
    expect(a).not.toBe(b);
    a.filters.clis.push('codex');
    a.group.collapsed.push('x');
    expect(b.filters.clis).toEqual([]);
    expect(overviewDefaults().group.collapsed).toEqual([]);
    expect(overviewDefaults().dock).toBeNull();
  });
});

describe('overviewClamp', () => {
  test('rounds, clamps and falls back on anything that is not a finite number', () => {
    expect(overviewClamp(3.6, [1, 8], 2)).toBe(4);
    expect(overviewClamp(0, [1, 8], 2)).toBe(1);
    expect(overviewClamp(99, [1, 8], 2)).toBe(8);
    for (const odd of ['5', Number.NaN, Infinity, undefined, null]) expect(overviewClamp(odd, [1, 8], 2)).toBe(2);
  });
});

describe('normalizeOverviewPrefs', () => {
  test('anything that is not an object is the defaults', () => {
    for (const raw of [null, undefined, 'text', 5]) expect(normalizeOverviewPrefs(raw)).toEqual(overviewDefaults());
  });

  test('keeps the values it knows, clamps numbers and returns unknown ones to the default', () => {
    const prefs = normalizeOverviewPrefs({
      includeClosed: true,
      showArchived: true,
      filters: { status: 'running', clis: ['codex', 'nope'] },
      sort: { by: 'name', dir: 'asc' },
      group: { by: 'folder', display: 'carousels', axis: 'down', fit: true, collapsed: ['a', 3, 'b'] },
      layout: { mode: 'rows', cols: 99, rows: 0, cardWidth: 10, cardHeight: 5000 },
      search: { inMessages: true, which: 'last', n: 3.4 },
      dock: { side: 'right' },
    });
    expect(prefs).toMatchObject({
      includeClosed: true,
      showArchived: true,
      filters: { status: 'running', clis: ['codex'] },
      sort: { by: 'name', dir: 'asc' },
      group: { by: 'folder', display: 'carousels', axis: 'down', fit: true, collapsed: ['a', 'b'] },
      layout: { mode: 'rows', cols: 8, rows: 1, cardWidth: 320, cardHeight: 1200 },
      search: { inMessages: true, which: 'last', n: 3 },
      dock: { side: 'right' },
    });
    const odd = normalizeOverviewPrefs({
      group: { display: 'tabs', axis: 'diagonal', fit: 'yes', collapsed: 'x' },
      layout: { mode: 'cube', cols: 'two' },
      search: { inMessages: 'yes', which: 'middle', n: 'one' },
    });
    expect(odd.group).toMatchObject({ display: 'sections', axis: 'across', fit: false, collapsed: [] });
    expect(odd.layout).toMatchObject({ mode: 'grid-fit', cols: 2 });
    expect(odd.search).toEqual({ inMessages: false, which: 'first', n: 1 });
    expect(normalizeOverviewPrefs({ group: { which: 'all' }, search: { which: 'all' } }).search.which).toBe('all');
    expect(normalizeOverviewPrefs({ group: null, layout: 'x', search: 3 })).toEqual(overviewDefaults());
  });
});

describe('loading and saving the choices', () => {
  test('without any saved choice the old Sessions tab choices are carried over, once', () => {
    const storage = memory({ 'sessions.status': 'attention', 'sessions.order': 'priority', 'sessions.groupByFolders': '1' });
    const migrated = loadOverviewPrefs(storage);
    expect([migrated.filters.status, migrated.sort.by, migrated.group.by]).toEqual(['attention', 'priority', 'folder']);
    saveOverviewPrefs(storage, migrated);
    storage.setItem('sessions.status', 'running');
    expect(loadOverviewPrefs(storage).filters.status).toBe('attention');
    const recent = loadOverviewPrefs(memory({ 'sessions.order': 'recent', 'sessions.pinned': 'pinned' }));
    expect([recent.sort.by, recent.filters.pinned, recent.group.by]).toEqual(['activity', 'pinned', 'none']);
  });

  test('a project keeps prefs of its own, from the defaults, and loses a project filter or grouping', () => {
    const storage = memory({ 'sessions.status': 'attention', [OVERVIEW_PREFS_KEY]: JSON.stringify({ sort: { by: 'name' } }) });
    expect(loadOverviewPrefs(storage, OVERVIEW_PROJECT_PREFS_KEY)).toEqual(overviewDefaults());
    const prefs = { ...overviewDefaults(), group: { ...overviewDefaults().group, by: 'project' as const }, filters: { ...overviewDefaults().filters, place: { kind: 'project' as const, id: 'p1' } } };
    saveOverviewPrefs(storage, prefs, OVERVIEW_PROJECT_PREFS_KEY);
    const loaded = loadOverviewPrefs(storage, OVERVIEW_PROJECT_PREFS_KEY);
    expect(loaded.group.by).toBe('none');
    expect(loaded.filters.place).toBeNull();
    expect(loadOverviewPrefs(storage).sort.by).toBe('name');
    expect(storage.store.has(OVERVIEW_PROJECT_PREFS_KEY)).toBe(true);
  });

  test('junk, a missing storage or a storage that throws gives the defaults, and saving never throws', () => {
    expect(loadOverviewPrefs(memory({ [OVERVIEW_PREFS_KEY]: '{not json', 'sessions.status': 'attention' }))).toEqual(overviewDefaults());
    expect(loadOverviewPrefs(throwing)).toEqual(overviewDefaults());
    expect(() => {
      saveOverviewPrefs(throwing, overviewDefaults());
    }).not.toThrow();
    const undef: OverviewStorage = { getItem: vi.fn(), setItem: () => undefined };
    expect(loadOverviewPrefs(undef, OVERVIEW_PROJECT_PREFS_KEY)).toEqual(overviewDefaults());
    expect(loadOverviewPrefs(undef).filters.status).toBe('all');
  });
});

describe('filters, periods and live states', () => {
  test('a filter is active only when one of the five is set; sort and group never are', () => {
    const base = overviewDefaults();
    expect(overviewFiltersActive(base)).toBe(false);
    expect(overviewFiltersActive({ filters: { ...base.filters, status: 'running' } })).toBe(true);
    expect(overviewFiltersActive({ filters: { ...base.filters, place: { kind: 'folder', path: '/a' } } })).toBe(true);
    const sorted: OverviewPrefs = { ...base, sort: { by: 'name', dir: 'asc' }, group: { ...base.group, by: 'folder' } };
    expect(overviewFiltersActive(sorted)).toBe(false);
  });

  test('periods follow local midnight', () => {
    const now = new Date(2026, 5, 15, 10, 0).getTime();
    const at = (day: number, hour = 12): number => new Date(2026, 5, day, hour, 0).getTime();
    expect(periodOf(at(15, 0) + 60000, now)).toBe('today');
    expect(periodOf(at(14), now)).toBe('yesterday');
    expect(periodOf(at(13), now)).toBe('3d');
    expect(periodOf(at(9), now)).toBe('7d');
    expect(periodOf(new Date(2026, 4, 20).getTime(), now)).toBe('30d');
    expect(periodOf(new Date(2026, 3, 1).getTime(), now)).toBe('older');
    expect(passesPeriod(at(13), '7d', now)).toBe(true);
    expect(passesPeriod(at(14), 'today', now)).toBe(false);
    expect(passesPeriod(at(1), 'any', now)).toBe(true);
  });

  test('a live state follows the agreed priority', () => {
    const probes = (on: { run?: boolean; input?: boolean; busy?: boolean; ready?: boolean }) => ({
      isRunning: () => !!on.run,
      needsInput: () => !!on.input,
      isBusy: () => !!on.busy,
      isResponseReady: () => !!on.ready,
    });
    expect(liveStateOf('a', probes({ run: true, input: true, busy: true, ready: true }))).toBe('attention');
    expect(liveStateOf('a', probes({ run: true, busy: true, ready: true }))).toBe('working');
    expect(liveStateOf('a', probes({ run: true, ready: true }))).toBe('ready');
    expect(liveStateOf('a', probes({ run: true }))).toBe('idle');
    expect(liveStateOf('a', probes({}))).toBe('stopped');
  });

  test('a session is of the CLI it ran with, a terminal first, any other runtime Claude', () => {
    expect(overviewCliOf({ sessionId: 'a', type: 'terminal', runtime: 'codex' })).toBe('terminal');
    expect(overviewCliOf({ sessionId: 'a', runtime: 'codex' })).toBe('codex');
    expect(overviewCliOf({ sessionId: 'a', runtime: 'opencode' })).toBe('opencode');
    expect(overviewCliOf({ sessionId: 'a', runtime: 'mystery' })).toBe('claude');
    expect(overviewCliOf({ sessionId: 'a' })).toBe('claude');
  });
});

describe('orderCards', () => {
  const sort: SessionView['sort'] = { by: 'activity', dir: 'desc' };
  const card = (id: string, sortTime: number, live = true): OverviewCard => ({
    id,
    sortTime,
    live,
    pinned: false,
    running: false,
    state: 'idle',
    placeLabel: '',
    earlier: 0,
    earlierIds: [],
    session: { sessionId: id },
  });
  const ids = (cards: OverviewCard[]): string[] => cards.map((c) => c.id);

  test('sorts without an earlier order, with resort, and with no cards', () => {
    const cards = [card('a', 1), card('b', 3), card('c', 2)];
    expect(ids(orderCards(cards, { sort }))).toEqual(['b', 'c', 'a']);
    expect(ids(orderCards(cards, { sort, previousIds: null }))).toEqual(['b', 'c', 'a']);
    expect(ids(orderCards([], { sort, previousIds: ['a'] }))).toEqual([]);
    expect(ids(orderCards(cards, { sort, previousIds: ['a', 'c', 'b'], resort: true }))).toEqual(['b', 'c', 'a']);
  });

  test('keeps the places held, new live cards go on top, closed ones not placed before go last by the sort', () => {
    const cards = [card('a', 1), card('b', 3), card('c', 2)];
    expect(ids(orderCards(cards, { sort, previousIds: ['a', 'c', 'b'] }))).toEqual(['a', 'c', 'b']);
    const more = [...cards, card('n', 9), card('z', 8, false), card('y', 7, false)];
    expect(ids(orderCards(more, { sort, previousIds: ['a', 'c', 'b'] }))).toEqual(['n', 'a', 'c', 'b', 'z', 'y']);
    expect(ids(orderCards([card('a', 1, false), card('b', 2, false)], { sort, previousIds: ['a'] }))).toEqual(['a', 'b']);
  });
});

describe('geometry and pages', () => {
  const layout = (over: Partial<OverviewLayout>): OverviewLayout => ({ ...overviewDefaults().layout, ...over });
  const size = (count: number, gap?: number) => (gap === undefined ? { width: 1000, height: 800, count } : { width: 1000, height: 800, count, gap });

  test('a fit grid pages, a screenful of cols by rows', () => {
    const fit = layoutGeometry(layout({ mode: 'grid-fit', cols: 2, rows: 2 }), size(9));
    expect(fit).toMatchObject({ perPage: 4, pages: 3, cols: 2, rows: 2, cardWidth: (1000 - 14) / 2, cardHeight: (800 - 14) / 2 });
    expect(layoutGeometry(layout({ mode: 'grid-fit' }), size(0)).pages).toBe(1);
    expect(layoutGeometry(layout({ mode: 'grid-fit', cols: 2, rows: 2 }), size(9, 0)).cardWidth).toBe(500);
  });

  test('the others scroll, so they are one page', () => {
    expect(layoutGeometry(layout({ mode: 'grid-down', cols: 3 }), size(9))).toMatchObject({ cols: 3, rows: 3, cardHeight: 450, pages: 1, perPage: 9 });
    expect(layoutGeometry(layout({ mode: 'grid-across', rows: 2, cardWidth: 600 }), size(9))).toMatchObject({ rows: 2, cols: 5, cardWidth: 600, cardHeight: (800 - 14) / 2, pages: 1 });
    expect(layoutGeometry(layout({ mode: 'rows' }), size(5))).toMatchObject({ cols: 1, rows: 5, cardWidth: 1000 });
    expect(layoutGeometry(layout({ mode: 'columns' }), size(5))).toMatchObject({ cols: 5, rows: 1, cardHeight: 800 });
    expect(layoutGeometry(layout({ mode: 'rows' }), size(0)).rows).toBe(1);
  });

  test('a page slice is its cards, nothing past the end, and the first page for a negative number', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(pageSlice(items, 0, 4)).toEqual([1, 2, 3, 4]);
    expect(pageSlice(items, 2, 4)).toEqual([9]);
    expect(pageSlice(items, 5, 4)).toEqual([]);
    expect(pageSlice(items, -3, 4)).toEqual([1, 2, 3, 4]);
  });
});

describe('the lifecycle', () => {
  test('opens by mounting, closes once, and ignores the close its own mount causes', () => {
    const calls: string[] = [];
    const lifecycle = createOverviewLifecycle({
      mount: () => {
        calls.push('mount');
        lifecycle.close('page');
      },
      unmount: (reason) => {
        calls.push(`unmount:${String(reason)}`);
      },
    });
    expect(lifecycle.isOpen()).toBe(false);
    lifecycle.close('tab');
    expect(calls).toEqual([]);
    lifecycle.open();
    expect(lifecycle.isOpen()).toBe(true);
    expect(calls).toEqual(['mount']);
    lifecycle.close('tab');
    lifecycle.close('tab');
    expect(lifecycle.isOpen()).toBe(false);
    expect(calls).toEqual(['mount', 'unmount:tab']);
  });

  test('a mount that throws is not left "opening"', () => {
    const unmount = vi.fn();
    const lifecycle = createOverviewLifecycle({
      mount: () => {
        throw new Error('boom');
      },
      unmount,
    });
    expect(() => {
      lifecycle.open();
    }).toThrow('boom');
    lifecycle.close();
    expect(unmount).toHaveBeenCalledTimes(1);
  });
});
