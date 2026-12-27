// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state behind the top of the Git tab (bar-state.ts) and the repository tabs that feed it (WorkspaceRepoTabs): whose
// row is taken, when a draw is asked for, and the services read from main, kept when a read fails.
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RepoForges } from '../../../../shared/src/remote/dto-issues';
import { FORGES_STALE_MS, forgesOfRepo, gitBarModel, gitBarVersion, hasGitBar, openGitBar, publishRepoRow, readForges, refreshForges, resetGitBars, rowOfView, subscribeGitBar } from './bar-state';
import { WorkspaceRepoTabs } from './WorkspaceRepoTabs';

const repo = (path: string, extra: Partial<RepoForges> = {}): RepoForges => ({ path, github: false, gitlab: false, otherHosts: [], ...extra });
const REPOS = [{ path: '/w/a' }, { path: '/w/b' }];
const row = (primary: string, extra = {}) => ({ repos: REPOS, selection: { primary, paths: [primary] }, ...extra });
const nothing = () => ({ primary: null, paths: [] });
const microtasks = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

let getProjectForges: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<unknown>>>;
beforeEach(() => {
  getProjectForges = vi.fn(() => Promise.resolve({ ok: true, repositories: [repo('/w/a', { github: true }), repo('/w/b', { gitlab: true })] }));
  Object.assign(window, { api: { getProjectForges } });
});
afterEach(() => {
  resetGitBars();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('the row of repositories', () => {
  test('only the view on screen gives it, and the last one stays until the next view gives its own', () => {
    expect(hasGitBar('p')).toBe(false);
    publishRepoRow('p', 'history', row('/w/a'));
    expect(gitBarModel('p', 'history')).toEqual({ row: null, views: ['history', 'worktrees'], unknownHosts: null, reading: false });
    expect(rowOfView('p', 'history')).toBeNull();
    openGitBar('p', { view: 'history', handed: nothing, onMove: vi.fn() });
    publishRepoRow('p', 'history', row('/w/a'));
    openGitBar('p', { view: 'issues', handed: () => ({ primary: '/w/b', paths: [] }), onMove: vi.fn() });
    publishRepoRow('p', 'history', row('/w/a'));
    expect(gitBarModel('p', 'issues')).toMatchObject({ row: { selection: { primary: '/w/b' } } });
    expect(rowOfView('p', 'issues')).toBeNull();
    publishRepoRow('p', 'issues', row('/w/a'));
    expect(gitBarModel('p', 'issues')).toMatchObject({ row: { selection: { primary: '/w/a' } } });
    expect(rowOfView('p', 'issues')).not.toBeNull();
  });

  test("Worktrees, which lists them by name, keeps the project's order, with a repository inside a folder last", async () => {
    const byName = { ...row('/w/a'), repos: [{ path: '/w/a/nested' }, { path: '/w/b' }, { path: '/w/a' }] };
    const order = () => gitBarModel('p', 'worktrees').row?.repos?.map((shown) => shown.path);
    openGitBar('p', { view: 'worktrees', handed: nothing, onMove: vi.fn() });
    publishRepoRow('p', 'worktrees', byName);
    expect(order()).toEqual(['/w/a/nested', '/w/b', '/w/a']);
    await readForges('p');
    expect(order()).toEqual(['/w/a', '/w/b', '/w/a/nested']);
  });

  test('a view handed no repository shows the last row as it was', () => {
    openGitBar('p', { view: 'history', handed: nothing, onMove: vi.fn() });
    publishRepoRow('p', 'history', row('/w/b'));
    openGitBar('p', { view: 'worktrees', handed: nothing, onMove: vi.fn() });
    expect(gitBarModel('p', 'worktrees').row?.selection?.primary).toBe('/w/b');
  });

  test('the same row again asks for no draw but its clicks are the new ones; a row without repositories is one too', () => {
    openGitBar('p', { view: 'history', handed: nothing, onMove: vi.fn() });
    const heard = vi.fn<() => void>();
    const leave = subscribeGitBar(heard);
    publishRepoRow('p', 'history', row('/w/a'));
    const onOnly = vi.fn();
    const before = gitBarVersion();
    publishRepoRow('p', 'history', row('/w/a', { onOnly }));
    expect([heard.mock.calls.length, gitBarVersion()]).toEqual([1, before]);
    expect(rowOfView('p', 'history')?.onOnly).toBe(onOnly);
    publishRepoRow('p', 'history', { repos: null, selection: null });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(gitBarModel('p', 'history').row?.selection).toEqual({ primary: null, paths: [] });
    leave();
    publishRepoRow('p', 'history', row('/w/b'));
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe('the services of the repositories', () => {
  test("a repository main did not list takes the first one's; a project with none has neither, and nothing to say", async () => {
    expect(forgesOfRepo('p', '/w/a')).toBeNull();
    await readForges('p');
    expect(forgesOfRepo('p', '/w/b')?.gitlab).toBe(true);
    expect(forgesOfRepo('p', '/w/a/nested')?.path).toBe('/w/a');
    getProjectForges.mockResolvedValue({ ok: true, repositories: [] });
    await readForges('empty');
    expect(forgesOfRepo('empty', null)).toEqual(repo(''));
    expect(gitBarModel('empty', 'history')).toMatchObject({ views: ['history', 'worktrees'], unknownHosts: null });
  });

  test('a read that fails, or gives no list, leaves what was known', async () => {
    await readForges('p');
    getProjectForges.mockRejectedValueOnce(new Error('Project not found'));
    await readForges('p');
    getProjectForges.mockResolvedValueOnce({ error: 'no' });
    await readForges('p');
    getProjectForges.mockResolvedValueOnce(null);
    await readForges('p', { fresh: true });
    expect(forgesOfRepo('p', '/w/a')?.github).toBe(true);
    expect(gitBarModel('p', 'history').reading).toBe(false);
  });

  test('while glab has not said which hosts are GitLab servers, a repository on another host is not known yet; they are read again every two seconds until it has', async () => {
    vi.useFakeTimers();
    const asking = { ok: true, isAsking: true, repositories: [repo('/w/a', { otherHosts: ['git.example.test'] }), repo('/w/b', { github: true }), repo('/w/c')] };
    getProjectForges
      .mockResolvedValueOnce(asking)
      .mockResolvedValueOnce(asking)
      .mockResolvedValue({ ok: true, repositories: [repo('/w/a', { gitlab: true })] });
    await readForges('p');
    expect(forgesOfRepo('p', '/w/a')).toBeNull();
    expect(gitBarModel('p', 'history').unknownHosts).toBeNull();
    expect(forgesOfRepo('p', '/w/b')?.github).toBe(true);
    // One with no other host has nothing glab can say of.
    expect(forgesOfRepo('p', '/w/c')).toEqual(repo('/w/c'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(getProjectForges).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(forgesOfRepo('p', '/w/a')).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(forgesOfRepo('p', '/w/a')?.gitlab).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getProjectForges).toHaveBeenCalledTimes(3);
  });

  test('a read that fails while glab is asked ends the wait: what is known is said', async () => {
    vi.useFakeTimers();
    getProjectForges.mockResolvedValueOnce({ ok: true, isAsking: true, repositories: [repo('/w/a', { otherHosts: ['git.example.test'] })] }).mockRejectedValue(new Error('main is busy'));
    await readForges('p');
    await vi.advanceTimersByTimeAsync(2000);
    expect(forgesOfRepo('p', '/w/a')?.otherHosts).toEqual(['git.example.test']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getProjectForges).toHaveBeenCalledTimes(2);
  });

  test('a Mercurial tab has none to read', () => {
    refreshForges('hg:p');
    expect(getProjectForges).not.toHaveBeenCalled();
  });

  test('they are read one at a time, and drawing the tab again reads them only after a while', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
    refreshForges('p');
    void readForges('p');
    refreshForges('p');
    expect(getProjectForges).toHaveBeenCalledTimes(1);
    await microtasks();
    refreshForges('p');
    expect(getProjectForges).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_000_000 + FORGES_STALE_MS);
    refreshForges('p');
    expect(getProjectForges).toHaveBeenCalledTimes(2);
    await microtasks();
  });

  test('a view that the repository shown has not is left once its row came, and only then', async () => {
    const onMove = vi.fn();
    openGitBar('p', { view: 'issues', handed: () => ({ primary: '/w/b', paths: [] }), onMove });
    await readForges('p');
    expect(onMove).not.toHaveBeenCalled();
    publishRepoRow('p', 'issues', { repos: [], selection: null });
    await microtasks();
    expect(onMove).not.toHaveBeenCalled();
    publishRepoRow('p', 'issues', row('/w/b'));
    await microtasks();
    expect(onMove).toHaveBeenCalledExactlyOnceWith('gitlab-issues', '/w/b');
  });
});

describe('the repository tabs of a view', () => {
  test('are drawn where they are when the view is on its own', () => {
    const { container } = render(<WorkspaceRepoTabs projectId="alone" view="issues" {...row('/w/a')} />);
    expect(container.querySelectorAll('.gg-repo-option')).toHaveLength(2);
  });

  test('go to the top of the tab when there is one', () => {
    openGitBar('p', { view: 'issues', handed: nothing, onMove: vi.fn() });
    const { container } = render(<WorkspaceRepoTabs projectId="p" view="issues" {...row('/w/b')} />);
    expect(container.innerHTML).toBe('');
    expect(gitBarModel('p', 'issues').row).toMatchObject({ repos: REPOS, selection: { primary: '/w/b' } });
  });
});
