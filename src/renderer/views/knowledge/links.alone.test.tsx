// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links to the Node Knowledge tab (links.tsx) as the Files tab, the Git views and the Worktrees tab import them: with none
// of the tab itself, which hands them the page (knPageHooks, tab-data.ts) when it loads, and with the state it then reads.
// Run: npx vitest run src/renderer/views/knowledge/links.alone.test.tsx
import { afterEach, expect, test, vi } from 'vitest';
import { callsOf, must } from '../../../../testing/must';
import { knGitMenuItems, knOpenFileSymbols, knOpenImpact, knProjectById } from './links';
import { knImpactState, knowledgeTabs, knPageHooks, knSearchState, knState } from './tab-data';

const project = { id: 'p1', folders: [{ path: '/work/shop' }] };
const folder = '/work/shop';

afterEach(() => {
  knowledgeTabs.clear();
  delete knPageHooks.findProject;
  delete knPageHooks.showTab;
});

test('before the tab is loaded no project is found, so the menus of the History have no row for it', () => {
  expect(knProjectById('p1')).toBeNull();
  expect(knGitMenuItems({ projectId: 'p1', folderPath: folder }, 'uncommitted')).toEqual([]);
});

test('what is asked for before the tab is loaded waits in its state', () => {
  knOpenImpact(project, folder, 'since', 'abc1234');
  expect(knState(project)).toMatchObject({ view: 'impact', folder });
  expect(knImpactState(knState(project), folder)).toMatchObject({ against: 'since', ref: 'abc1234', autorun: true });
});

test('once it is loaded they find the project by its id and show the tab, on the view that was asked for', () => {
  const showTab = vi.fn();
  Object.assign(knPageHooks, { findProject: (id: string) => (id === 'p1' ? project : null), showTab });
  expect(knProjectById('gone')).toBeNull();
  must(knGitMenuItems({ projectId: 'p1', folderPath: folder }, 'uncommitted')[0]).onClick();
  expect(knState(project).view).toBe('impact');
  knOpenFileSymbols(project, folder, 'src/app.ts');
  expect(knState(project).view).toBe('search');
  expect(knSearchState(knState(project), folder)).toMatchObject({ filePattern: 'src/app.ts', autorun: true });
  expect(callsOf(showTab)).toEqual([[project], [project]]);
});
