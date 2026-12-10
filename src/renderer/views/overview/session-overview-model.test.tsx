// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model as islands-index.js publishes it: installed before
// session-view-model.js has run, so the constants made from SessionViewModel
// are made when first read (the classic script made them when it loaded).
import { afterEach, describe, expect, it } from 'vitest';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { installSessionOverviewModel } from '../../../../testing/page-names/views/overview/session-overview-model';

const page = window as unknown as Record<string, unknown>;
const NAMES = [
  'OVERVIEW_PREFS_KEY', 'OVERVIEW_PROJECT_PREFS_KEY', 'OVERVIEW_CLIS', 'OVERVIEW_CLI_LABELS', 'OVERVIEW_LAYOUTS',
  'OVERVIEW_SORTS', 'OVERVIEW_GROUPS', 'OVERVIEW_PERIODS', 'OVERVIEW_PERIOD_BUCKETS', 'OVERVIEW_STATUS_BUCKETS',
  'OVERVIEW_LIMITS', 'OVERVIEW_DEFAULTS', 'OVERVIEW_ALL_KEY', 'OVERVIEW_DAY_MS', 'overviewDefaults', 'overviewClamp',
  'normalizeOverviewPrefs', 'loadOverviewPrefs', 'saveOverviewPrefs', 'overviewFiltersActive', 'periodOf', 'passesPeriod',
  'liveStateOf', 'overviewCliOf', 'orderCards', 'buildOverview', 'overviewPlaces', 'layoutGeometry', 'pageSlice',
  'createOverviewLifecycle',
];

afterEach(() => {
  for (const name of [...NAMES, 'SessionViewModel']) delete page[name];
});

describe('installSessionOverviewModel', () => {
  it('publishes every name of the classic script without SessionViewModel on the page', () => {
    expect(() => installSessionOverviewModel()).not.toThrow();
    for (const name of NAMES) expect(Object.getOwnPropertyDescriptor(window, name), name).toBeDefined();
    expect(typeof page.buildOverview).toBe('function');
    expect(page.OVERVIEW_PREFS_KEY).toBe('overview.prefs.v1');
    expect(page.OVERVIEW_DAY_MS).toBe(86400000);
  });

  it('makes the constants from SessionViewModel when first read, then keeps them', () => {
    installSessionOverviewModel();
    page.SessionViewModel = SessionViewModel;
    expect(page.OVERVIEW_CLIS).toBe(SessionViewModel.CLIS);
    expect(page.OVERVIEW_SORTS).toBe(SessionViewModel.SORTS);
    expect(page.OVERVIEW_ALL_KEY).toBe('__all__');
    expect(page.OVERVIEW_DEFAULTS).toBe(page.OVERVIEW_DEFAULTS);
    expect((page.OVERVIEW_DEFAULTS as { layout: { mode: string } }).layout.mode).toBe('grid-fit');
    const fresh = (page.overviewDefaults as () => unknown)();
    expect(fresh).toEqual(page.OVERVIEW_DEFAULTS);
    expect(fresh).not.toBe(page.OVERVIEW_DEFAULTS);
  });

  it('calls its own functions through the page global, so a replacement is the one used', () => {
    installSessionOverviewModel();
    page.SessionViewModel = SessionViewModel;
    const storage = { getItem: () => null, setItem: () => undefined };
    page.overviewDefaults = () => ({ marker: true });
    expect((page.loadOverviewPrefs as (s: unknown, key: string) => unknown)(storage, 'overview.prefs.project.v1')).toEqual({ marker: true });
  });
});
