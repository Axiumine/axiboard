// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The strip on top of the sidebar: its buttons, in their order, and the ones
// whose tooltip opens a window of its own.
import { expect, test } from 'vitest';
import { mountIsland } from '../mount';
import { SidebarStrip } from './SidebarStrip';

const tipsOf = (row: Element | null): (string | undefined)[] => [...(row?.querySelectorAll<HTMLElement>('button') ?? [])].map((button) => button.dataset.tip ?? button.title);

test('one row: what changes the list, then what opens a page or a window, then Hide sidebar', () => {
  const page = document.createElement('div');
  mountIsland(page, <SidebarStrip />, { sync: true });
  expect(tipsOf(page.querySelector('.sidebar-pages'))).toEqual(['Terminals', 'Task Manager', 'Stats', 'Notifications', 'Global settings', 'Mobile devices']);
  expect(tipsOf(page.querySelector('.sidebar-lists'))).toEqual(['Projects', 'Agents', 'Files']);
  expect(tipsOf(page.querySelector('#sidebar-tabs')).at(-1)).toBe('Hide sidebar');
  const tabs = [...page.querySelectorAll<HTMLElement>('.sidebar-tab')];
  expect(tabs.map((tab) => tab.dataset.window).filter(Boolean)).toEqual(['task-manager', 'stats', 'notifications']);
});
