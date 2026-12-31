// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { APP_TABS } from '@/components/AppTabBar';
import { tabNumbers } from '../numbers';

describe('the numbers of the tabs', () => {
  it('are the ones the desktop has on the same icons', () => {
    const numbers = tabNumbers({
      projects: [{ status: 'active' }, { status: 'done' }, { status: 'active' }],
      running: 3,
      counts: { plans: 48, openedFiles: ['/a.md', '/b.md'] },
      accounts: 2,
      memory: '19%',
      unread: 4,
      version: '1.11.0',
    });
    expect(numbers).toEqual({ projects: '2', index: '3', plans: '48', opened: '2', stats: '2', processes: '19%', notifications: '4', settings: '1.11.0' });
    // Needs you says how many wait with a badge of its own, not with a number in its icon.
    expect(Object.keys(numbers)).toEqual(APP_TABS.map((tab) => tab.name).filter((name) => name !== 'needs'));
  });

  it('say zero where there is nothing, and nothing where it is not known', () => {
    expect(tabNumbers({ projects: [], running: 0, counts: { plans: 0, openedFiles: [] }, accounts: 0, memory: '', version: null })).toEqual({ projects: '0', index: '0', plans: '0', opened: '0' });
    expect(tabNumbers({})).toEqual({});
    expect([0, null, 250].map((unread) => tabNumbers({ unread }).notifications)).toEqual([undefined, undefined, '99+']);
  });
});
