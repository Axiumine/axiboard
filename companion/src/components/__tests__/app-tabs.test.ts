// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { APP_TABS } from '../AppTabBar';

describe('the tab bar', () => {
  it("follows the desktop's sidebar", () => {
    expect(APP_TABS.map((tab) => tab.name)).toEqual(['projects', 'index', 'plans', 'opened', 'stats', 'processes', 'notifications', 'settings']);
    expect(APP_TABS.find((tab) => tab.name === 'opened')?.label).toBe('Files');
  });
});
