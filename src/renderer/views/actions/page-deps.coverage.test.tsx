// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions view calls outside its own folder: each key of pageDeps hands its arguments to the module that defines it
// and gives back what it answers.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { calls, spy } = vi.hoisted(() => {
  const list: { name: string; args: unknown[] }[] = [];
  const make =
    (name: string, answer: unknown = `${name} answer`) =>
    (...args: unknown[]) => {
      list.push({ name, args });
      return answer;
    };
  return { calls: { list }, spy: make };
});

vi.mock('../../ui/context-menu', () => ({ showContextMenu: spy('showContextMenu') }));
vi.mock('../git-graph/state', () => ({ gitGraphState: spy('gitGraphState', { selectedRepo: 'graph' }) }));
vi.mock('../git-workspace/workspace', () => ({
  gitTabState: spy('gitTabState', { selectedRepo: 'tab' }),
  projectGitView: spy('projectGitView'),
  renderProjectGitWorkspace: spy('renderProjectGitWorkspace'),
  setProjectGitView: spy('setProjectGitView'),
}));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ selectedProject: spy('selectedProject', { id: 'p1' }), projectTab: spy('projectTab') }),
}));
vi.mock('../pull-requests/tab', () => ({
  prCloseFilterMenu: spy('prCloseFilterMenu'),
  prLoadRepositories: spy('prLoadRepositories', Promise.resolve()),
  prOpenCheckMenu: spy('prOpenCheckMenu', null),
  prRelative: spy('prRelative', '3 min ago'),
  prRepoPaths: spy('prRepoPaths', ['/r']),
  prSameSet: spy('prSameSet', true),
  prSavedRemote: spy('prSavedRemote', 'origin'),
  prSaveRemote: spy('prSaveRemote'),
  prTabState: spy('prTabState', { selectedRepo: 'pr' }),
}));
vi.mock('../web/WebPage', () => ({ openWebPagePanel: spy('openWebPagePanel') }));

import { installActionsIsland } from './island';
import { pageDeps } from './page-deps';

beforeEach(() => {
  calls.list.length = 0;
});

const last = () => calls.list.at(-1);

describe('pageDeps', () => {
  test('the menu, the project and the Git workspace helpers pass their arguments on', () => {
    const body = document.createElement('div');
    expect(pageDeps.showContextMenu([{ label: 'a' }], { x: 1, y: 2 })).toBe('showContextMenu answer');
    expect(last()).toEqual({ name: 'showContextMenu', args: [[{ label: 'a' }], { x: 1, y: 2 }] });
    expect(pageDeps.selectedProject()).toEqual({ id: 'p1' });
    expect(pageDeps.projectTab({ id: 'p1' })).toBe('projectTab answer');
    expect(last()).toEqual({ name: 'projectTab', args: [{ id: 'p1' }] });
    expect(pageDeps.projectGitView({ id: 'p1' })).toBe('projectGitView answer');
    expect(pageDeps.setProjectGitView({ id: 'p1' }, 'actions')).toBe('setProjectGitView answer');
    expect(last()).toEqual({ name: 'setProjectGitView', args: [{ id: 'p1' }, 'actions'] });
    expect(pageDeps.renderProjectGitWorkspace({ id: 'p1' }, body)).toBe('renderProjectGitWorkspace answer');
    expect(last()).toEqual({ name: 'renderProjectGitWorkspace', args: [{ id: 'p1' }, body] });
    expect(pageDeps.gitTabState('p1')).toEqual({ selectedRepo: 'tab' });
    expect(pageDeps.gitGraphState('p1')).toEqual({ selectedRepo: 'graph' });
    expect(pageDeps.openWebPagePanel({ url: 'https://example.test', title: 'T' })).toBe('openWebPagePanel answer');
    expect(last()).toEqual({ name: 'openWebPagePanel', args: [{ url: 'https://example.test', title: 'T' }] });
  });

  test('the Pull Requests helpers pass their arguments on and answer what they get', async () => {
    const button = document.createElement('button');
    const fill = () => {};
    const now = new Date(0);
    expect(pageDeps.prTabState('p1')).toEqual({ selectedRepo: 'pr' });
    expect(pageDeps.prSavedRemote('p1', '/r')).toBe('origin');
    expect(last()).toEqual({ name: 'prSavedRemote', args: ['p1', '/r'] });
    expect(pageDeps.prSaveRemote('p1', '/r', 'upstream')).toBe('prSaveRemote answer');
    expect(last()).toEqual({ name: 'prSaveRemote', args: ['p1', '/r', 'upstream'] });
    expect(pageDeps.prRelative('2026-01-01', now)).toBe('3 min ago');
    expect(last()).toEqual({ name: 'prRelative', args: ['2026-01-01', now] });
    expect(pageDeps.prRepoPaths({ id: 'p1' })).toEqual(['/r']);
    expect(pageDeps.prSameSet(['a'], ['a'])).toBe(true);
    expect(last()).toEqual({ name: 'prSameSet', args: [['a'], ['a']] });
    await expect(pageDeps.prLoadRepositories({ id: 'p1' }, { repositories: null })).resolves.toBeUndefined();
    expect(last()).toEqual({ name: 'prLoadRepositories', args: [{ id: 'p1' }, { repositories: null }] });
    expect(pageDeps.prCloseFilterMenu()).toBe('prCloseFilterMenu answer');
    expect(pageDeps.prOpenCheckMenu(button, 'menu', fill)).toBeNull();
    expect(last()).toEqual({ name: 'prOpenCheckMenu', args: [button, 'menu', fill] });
  });
});

describe('the Actions island', () => {
  test('installs nothing of its own: its callers import its views', () => {
    expect(() => installActionsIsland()).not.toThrow();
  });
});
