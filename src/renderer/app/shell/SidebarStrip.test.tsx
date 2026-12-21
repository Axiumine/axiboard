// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The strip on top of the sidebar: its buttons, in their order, and the ones
// whose tooltip opens a window of its own.
import { expect, test } from 'vitest';
import { mountIsland } from '../mount';
import { SidebarStrip } from './SidebarStrip';

test('the notification center sits just before the settings, and opens in a window of its own too', () => {
  const page = document.createElement('div');
  mountIsland(page, <SidebarStrip />, { sync: true });
  const tabs = [...page.querySelectorAll<HTMLElement>('.sidebar-tab')];
  expect(tabs.map(tab => tab.dataset.tip)).toEqual(['Projects', 'Sessions', 'Plans', 'Files', 'Stats', 'Command palette', 'Task Manager', 'Notifications', 'Global settings']);
  expect(tabs.map(tab => tab.dataset.window).filter(Boolean)).toEqual(['stats', 'task-manager', 'notifications']);
});
