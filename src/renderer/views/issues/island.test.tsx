// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Issues view is tied to when the page starts: the Pull Requests view's repositories and
// remotes, the todos' Start menu, the web panel and the plan's sessions badge.
import { expect, test, vi } from 'vitest';
import { installIssuesIsland } from './island';
import { pageDeps } from './page-deps';
import { must } from '../../../../testing/must';

const calls = vi.hoisted(() => ({
  prRepoPaths: vi.fn(() => ['/code/widgets']),
  prLoadRepositories: vi.fn(async () => {}),
  prSavedRemote: vi.fn(() => 'upstream'),
  prSaveRemote: vi.fn(),
  showStartItemMenu: vi.fn(),
  openWebPagePanel: vi.fn(),
  LinkedBadge: vi.fn(() => null),
}));
vi.mock('../pull-requests/tab', () => calls);
vi.mock('../project-page/start-menu', () => calls);
vi.mock('../project-page/LinkedBadge', () => calls);
vi.mock('../web/WebPage', () => calls);

test('each need of the view goes to the module that has it', async () => {
  installIssuesIsland();
  const project = { id: 'p1' };
  const holder = { repositories: null };
  const anchor = document.createElement('button');
  expect(pageDeps.repoPaths(project)).toEqual(['/code/widgets']);
  await pageDeps.loadRepositories(project, holder);
  expect(calls.prLoadRepositories).toHaveBeenCalledWith(project, holder);
  expect(pageDeps.savedRemote('p1', '/code/widgets')).toBe('upstream');
  pageDeps.saveRemote('p1', '/code/widgets', 'origin');
  expect(calls.prSaveRemote).toHaveBeenCalledWith('p1', '/code/widgets', 'origin');
  pageDeps.startMenu(project, { itemText: 'a/b#1', prompt: 'go' }, anchor);
  expect(calls.showStartItemMenu).toHaveBeenCalledWith(project, { kind: 'issues', itemText: 'a/b#1', prompt: 'go' }, anchor);
  pageDeps.openHere('https://x.test/', 'X');
  expect(calls.openWebPagePanel).toHaveBeenCalledWith({ url: 'https://x.test/', title: 'X' });
  const badge = must(pageDeps.Badge({ links: [], itemText: 'a/b#1' }));
  expect(badge.props).toEqual({ data: { links: [], trackerPath: '', planPath: '', todosPath: '' }, kind: 'issues', text: 'a/b#1' });
});
