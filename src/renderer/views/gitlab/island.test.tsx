// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the GitLab tab is tied to when the page starts: the repositories of the Pull Requests view and the web panel.
import { expect, test, vi } from 'vitest';
import { installGitlabIsland } from './island';
import { pageDeps } from './page-deps';

const calls = vi.hoisted(() => ({ prRepoPaths: vi.fn(() => ['/code/widgets']), prLoadRepositories: vi.fn(async () => {}), openWebPagePanel: vi.fn() }));
vi.mock('../pull-requests/tab', () => calls);
vi.mock('../web/WebPage', () => calls);

test('each need of the tab goes to the module that has it', async () => {
  installGitlabIsland();
  const project = { id: 'p1' };
  const holder = { repositories: null };
  expect(pageDeps.repoPaths(project)).toEqual(['/code/widgets']);
  await pageDeps.loadRepositories(project, holder);
  expect(calls.prLoadRepositories).toHaveBeenCalledWith(project, holder);
  pageDeps.openHere('https://x.test/', 'X');
  expect(calls.openWebPagePanel).toHaveBeenCalledWith({ url: 'https://x.test/', title: 'X' });
});

test('a tab that was not set up says so, and has no badge', async () => {
  vi.resetModules();
  const fresh = await import('./page-deps');
  const project = { id: 'p1' };
  expect(() => fresh.pageDeps.repoPaths(project)).toThrow('The GitLab tab is not set up');
  expect(() => fresh.pageDeps.loadRepositories(project, { repositories: null })).toThrow('The GitLab tab is not set up');
  expect(() => fresh.pageDeps.openHere('https://x.test/', 'X')).toThrow('The GitLab tab is not set up');
  expect(fresh.pageDeps.Badge({ text: 'x' })).toBeNull();
});
