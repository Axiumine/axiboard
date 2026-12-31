// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { APP_TABS, PHONE_TABS } from '../AppTabBar';

describe('the tab bar', () => {
  it("follows the desktop's sidebar", () => {
    expect(APP_TABS.map((tab) => tab.name)).toEqual(['projects', 'index', 'opened', 'stats', 'processes', 'notifications', 'settings']);
    expect(APP_TABS.find((tab) => tab.name === 'opened')?.label).toBe('Files');
    expect(APP_TABS.find((tab) => tab.name === 'index')?.label).toBe('Terminals');
  });
});

describe('the bar of a phone', () => {
  it('has six, Needs you first, with no page for more', () => {
    expect(PHONE_TABS.map((tab) => tab.label)).toEqual(['Needs you', 'Projects', 'Terminals', 'Agents', 'Files', 'Settings']);
  });
});
