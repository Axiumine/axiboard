// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model as islands-index.js publishes it: installed before
// session-view-model.js has run, so the constants made from SessionViewModel
// are made when first read (the classic script made them when it loaded).
import { afterEach, describe, expect, it } from 'vitest';
import { fieldOf } from '../../../common/unknown-values';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { callWindowGlobal, windowGlobal } from '../../../../testing/overview-stand-ins';
import { installSessionOverviewModel } from '../../../../testing/page-names/views/overview/session-overview-model';

const NAMES = [
  'OVERVIEW_PREFS_KEY',
  'OVERVIEW_PROJECT_PREFS_KEY',
  'OVERVIEW_CLIS',
  'OVERVIEW_CLI_LABELS',
  'OVERVIEW_LAYOUTS',
  'OVERVIEW_SORTS',
  'OVERVIEW_GROUPS',
  'OVERVIEW_PERIODS',
  'OVERVIEW_PERIOD_BUCKETS',
  'OVERVIEW_STATUS_BUCKETS',
  'OVERVIEW_LIMITS',
  'OVERVIEW_DEFAULTS',
  'OVERVIEW_ALL_KEY',
  'OVERVIEW_DAY_MS',
  'overviewDefaults',
  'overviewClamp',
  'normalizeOverviewPrefs',
  'loadOverviewPrefs',
  'saveOverviewPrefs',
  'overviewFiltersActive',
  'periodOf',
  'passesPeriod',
  'liveStateOf',
  'overviewCliOf',
  'orderCards',
  'buildOverview',
  'overviewPlaces',
  'layoutGeometry',
  'pageSlice',
  'createOverviewLifecycle',
];

afterEach(() => {
  for (const name of [...NAMES, 'SessionViewModel']) Reflect.deleteProperty(window, name);
});

describe('installSessionOverviewModel', () => {
  it('publishes every name of the classic script without SessionViewModel on the page', () => {
    expect(() => installSessionOverviewModel()).not.toThrow();
    for (const name of NAMES) expect(Object.getOwnPropertyDescriptor(window, name), name).toBeDefined();
    expect(typeof windowGlobal('buildOverview')).toBe('function');
    expect(windowGlobal('OVERVIEW_PREFS_KEY')).toBe('overview.prefs.v1');
    expect(windowGlobal('OVERVIEW_DAY_MS')).toBe(86400000);
  });

  it('makes the constants from SessionViewModel when first read, then keeps them', () => {
    installSessionOverviewModel();
    Reflect.set(window, 'SessionViewModel', SessionViewModel);
    expect(windowGlobal('OVERVIEW_CLIS')).toBe(SessionViewModel.CLIS);
    expect(windowGlobal('OVERVIEW_SORTS')).toBe(SessionViewModel.SORTS);
    expect(windowGlobal('OVERVIEW_ALL_KEY')).toBe('__all__');
    expect(windowGlobal('OVERVIEW_DEFAULTS')).toBe(windowGlobal('OVERVIEW_DEFAULTS'));
    expect(fieldOf(fieldOf(windowGlobal('OVERVIEW_DEFAULTS'), 'layout'), 'mode')).toBe('grid-fit');
    const fresh = callWindowGlobal('overviewDefaults');
    expect(fresh).toEqual(windowGlobal('OVERVIEW_DEFAULTS'));
    expect(fresh).not.toBe(windowGlobal('OVERVIEW_DEFAULTS'));
  });

  it('calls its own functions through the page global, so a replacement is the one used', () => {
    installSessionOverviewModel();
    Reflect.set(window, 'SessionViewModel', SessionViewModel);
    const storage = { getItem: () => null, setItem: () => undefined };
    Reflect.set(window, 'overviewDefaults', () => ({ marker: true }));
    expect(callWindowGlobal('loadOverviewPrefs', storage, 'overview.prefs.project.v1')).toEqual({ marker: true });
  });
});
