// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitLab's views are tied to when the page starts: the repositories of the Pull Requests view, the Start menu, the web
// panel and the plan's sessions badge.
import type { ReactElement } from 'react';
import { expect, test, vi } from 'vitest';
import { installGitlabIsland } from './island';
import { pageDeps } from './page-deps';
import { unchecked } from '../../../../testing/stand-in';

const calls = vi.hoisted(() => ({ prRepoPaths: vi.fn(() => ['/code/widgets']), prLoadRepositories: vi.fn(async () => {}), openWebPagePanel: vi.fn(), showStartItemMenu: vi.fn(), LinkedBadge: () => null, gitDiffLines: vi.fn(() => '<span>diff</span>') }));
vi.mock('../pull-requests/tab', () => calls);
vi.mock('../project-page/start-menu', () => calls);
vi.mock('../project-page/LinkedBadge', () => calls);
vi.mock('../web/WebPage', () => calls);
vi.mock('../project-page/start-menu', () => calls);
vi.mock('../project-page/LinkedBadge', () => calls);
vi.mock('../git-workspace/workspace', () => calls);

test('each need of the tab goes to the module that has it', async () => {
  installGitlabIsland();
  const project = { id: 'p1' };
  const holder = { repositories: null };
  const anchor = document.createElement('button');
  expect(pageDeps.repoPaths(project)).toEqual(['/code/widgets']);
  await pageDeps.loadRepositories(project, holder);
  expect(calls.prLoadRepositories).toHaveBeenCalledWith(project, holder);
  pageDeps.startMenu(project, 'gitlab-issues', { itemText: 'a/b#1', prompt: 'go' }, anchor);
  expect(calls.showStartItemMenu).toHaveBeenCalledWith(project, { kind: 'gitlab-issues', itemText: 'a/b#1', prompt: 'go' }, anchor);
  pageDeps.openHere('https://x.test/', 'X');
  expect(calls.openWebPagePanel).toHaveBeenCalledWith({ url: 'https://x.test/', title: 'X' });
  const badge = unchecked<ReactElement>(pageDeps.SessionBadge({ links: [], kind: 'gitlab-issues', text: 'a/b#1' }));
  expect(badge.props).toEqual({ data: { links: [] }, kind: 'gitlab-issues', text: 'a/b#1' });
});

test('the Start menu files a session under the plan file of the item, and the badge reads the sessions filed there', () => {
  installGitlabIsland();
  const anchor = document.createElement('button');
  pageDeps.startMenu({ id: 'p1' }, 'gitlab-mrs', { itemText: 'acme/widgets!1', prompt: 'Work' }, anchor);
  expect(calls.showStartItemMenu).toHaveBeenCalledWith({ id: 'p1' }, { kind: 'gitlab-mrs', itemText: 'acme/widgets!1', prompt: 'Work' }, anchor);
  const links = [{ file: 'gitlab-mrs', itemText: 'acme/widgets!1', sessionId: 's', kind: 'started', at: 'now' }];
  const badge = unchecked<{ type: unknown; props: { data: unknown; kind: string; text: string } }>(pageDeps.SessionBadge({ links, kind: 'gitlab-mrs', text: 'acme/widgets!1' }));
  expect(badge.type).toBe(calls.LinkedBadge);
  expect(badge.props).toEqual({ data: { links }, kind: 'gitlab-mrs', text: 'acme/widgets!1' });
  expect(pageDeps.gitDiffLines('+a', { filename: 'a.go' })).toBe('<span>diff</span>');
  expect(calls.gitDiffLines).toHaveBeenCalledWith('+a', { filename: 'a.go' });
});

test('a tab that was not set up says so, and has no badge', async () => {
  vi.resetModules();
  const fresh = await import('./page-deps');
  const project = { id: 'p1' };
  expect(() => fresh.pageDeps.repoPaths(project)).toThrow('The GitLab views are not set up');
  expect(() => fresh.pageDeps.loadRepositories(project, { repositories: null })).toThrow('The GitLab views are not set up');
  expect(() => fresh.pageDeps.startMenu(project, 'gitlab-issues', { itemText: 'x', prompt: 'y' }, document.createElement('i'))).toThrow('The GitLab views are not set up');
  expect(() => fresh.pageDeps.openHere('https://x.test/', 'X')).toThrow('The GitLab views are not set up');
  expect(() => fresh.pageDeps.startMenu(project, 'gitlab-mrs', { itemText: 'x', prompt: 'y' }, document.body)).toThrow('The GitLab views are not set up');
  expect(fresh.pageDeps.Badge({ text: 'x' })).toBeNull();
  expect(fresh.pageDeps.SessionBadge({ links: [], kind: 'gitlab-mrs', text: 'x' })).toBeNull();
  expect(fresh.pageDeps.gitDiffLines('a < b && c > d', { filename: 'x' })).toBe('a &lt; b &amp;&amp; c &gt; d');
});
