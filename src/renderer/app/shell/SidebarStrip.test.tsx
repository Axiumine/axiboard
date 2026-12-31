// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The strip on top of the sidebar: its buttons, in their order, and the ones
// whose tooltip opens a window of its own.
import { expect, test } from 'vitest';
import { mountIsland } from '../mount';
import { SidebarStrip } from './SidebarStrip';

const tipsOf = (row: Element | null): (string | undefined)[] => [...(row?.querySelectorAll<HTMLElement>('button') ?? [])].map((button) => button.dataset.tip ?? button.title);

test('what opens a page or a window is on the upper row, the lists and Hide sidebar on the lower one', () => {
  const page = document.createElement('div');
  mountIsland(page, <SidebarStrip />, { sync: true });
  expect(tipsOf(page.querySelector('.sidebar-pages'))).toEqual(['Task Manager', 'Stats', 'Notifications', 'Global settings', 'Mobile devices']);
  expect(tipsOf(page.querySelector('.sidebar-lists'))).toEqual(['Projects', 'Sessions', 'Agents', 'Plans', 'Files', 'Hide sidebar']);
  const tabs = [...page.querySelectorAll<HTMLElement>('.sidebar-tab')];
  expect(tabs.map((tab) => tab.dataset.window).filter(Boolean)).toEqual(['task-manager', 'stats', 'notifications']);
});
