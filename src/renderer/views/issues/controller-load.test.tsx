// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's controller reading the shown repository's list: when it reads, and what it makes of the page.
// Run: npx vitest run src/renderer/views/issues/controller-load.test.tsx
import { describe, expect, test } from 'vitest';
import { deferred } from '../../../../testing/test-dom';
import { api, issue, lastQuery, page, PATH, project, shown, setUpIssuesControllerWorld } from '../../../../testing/issues-controller-world';
import { IssuesController, ISSUES_STALE_MS } from './controller';
import type { IssuesAnswer } from './model';

setUpIssuesControllerWorld();

describe('loadShown', () => {
  test('reads nothing without a repository, or for a folder that is not a git repository', async () => {
    await new IssuesController(project).loadShown();
    await shown({ git: false }).loadShown();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('reads the list of a repository that was not read', async () => {
    const ctl = shown({ git: true });
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('does not read a list that is fresh, or one that is being read', async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.loadedAt = Date.now();
    await ctl.loadShown();
    data.loadedAt = 0;
    data.loading = true;
    await ctl.loadShown();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('reads again a list that is stale, and one that ended in an error even when it is fresh', async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.loadedAt = Date.now() - ISSUES_STALE_MS - 1;
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    data.loadedAt = Date.now();
    data.error = 'Broke';
    await ctl.loadShown();
    expect(api.getIssues).toHaveBeenCalledTimes(2);
  });
});

describe('load', () => {
  test('asks for the query, and for the remote only when one was chosen', async () => {
    const ctl = shown();
    ctl.repoData(PATH).query = 'is:closed';
    await ctl.load(PATH);
    expect(lastQuery()).toEqual({ query: 'is:closed' });
    ctl.repoData(PATH).remote = 'origin';
    await ctl.load(PATH);
    expect(lastQuery()).toEqual({ remote: 'origin', query: 'is:closed' });
  });

  test('applies the page: the issues, the counts, the repository, and when it was read', async () => {
    api.getIssues.mockResolvedValue(page([issue(1), issue(2)], { remotes: [{ name: 'origin', slug: 'acme/widgets' }], hasNextPage: true, endCursor: 'c2', totalCount: 9, openCount: 7, closedCount: 2 }));
    const ctl = shown();
    const data = ctl.repoData(PATH);
    const before = Date.now();
    const loading = ctl.load(PATH);
    expect(data.loading).toBe(true);
    await loading;
    expect(data).toMatchObject({
      loading: false,
      error: null,
      nameWithOwner: 'acme/widgets',
      repoId: 'R_1',
      totalCount: 9,
      openCount: 7,
      closedCount: 2,
      hasNextPage: true,
      endCursor: 'c2',
      remotes: [{ name: 'origin', slug: 'acme/widgets' }],
    });
    expect(data.items.map((item) => item.number)).toEqual([1, 2]);
    expect(data.loadedAt).toBeGreaterThanOrEqual(before);
  });

  test('an answer that leaves things out leaves the counts at nothing and keeps the repository and the remotes it had', async () => {
    api.getIssues.mockResolvedValue({ ok: true });
    const ctl = shown();
    const data = ctl.repoData(PATH);
    Object.assign(data, { repoId: 'R_old', remotes: [{ name: 'a', slug: 'a/a' }], items: [issue(5)], totalCount: 4 });
    await ctl.load(PATH);
    expect(data).toMatchObject({
      items: [],
      repoId: 'R_old',
      remotes: [{ name: 'a', slug: 'a/a' }],
      nameWithOwner: '',
      totalCount: 0,
      openCount: 0,
      closedCount: 0,
      hasNextPage: false,
      endCursor: null,
      error: null,
    });
  });

  test('more asks for what follows the cursor, and adds the issues it did not have', async () => {
    const ctl = shown();
    api.getIssues.mockResolvedValueOnce(page([issue(1), issue(2)], { hasNextPage: true, endCursor: 'c2' }));
    await ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(2), issue(3)]));
    await ctl.load(PATH, { more: true });
    expect(lastQuery()).toEqual({ query: 'is:open', after: 'c2' });
    expect(ctl.repoData(PATH).items.map((item) => item.number)).toEqual([1, 2, 3]);
  });

  test('a page that is not more takes the place of the issues', async () => {
    const ctl = shown();
    api.getIssues.mockResolvedValueOnce(page([issue(1), issue(2)]));
    await ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(3)]));
    await ctl.load(PATH);
    expect(ctl.repoData(PATH).items.map((item) => item.number)).toEqual([3]);
  });

  test("an error is kept, in main's words or in ours, with the issues that were there and the remotes it names", async () => {
    const ctl = shown();
    const data = ctl.repoData(PATH);
    data.items = [issue(1)];
    api.getIssues.mockResolvedValueOnce({ error: 'No network', remotes: [{ name: 'origin', slug: 'acme/widgets' }] });
    await ctl.load(PATH);
    expect(data).toMatchObject({ loading: false, error: 'No network', remotes: [{ name: 'origin', slug: 'acme/widgets' }] });
    expect(data.items).toHaveLength(1);
    api.getIssues.mockResolvedValueOnce({ ok: false });
    await ctl.load(PATH);
    expect(data.error).toBe('Could not read the issues.');
    expect(data.remotes).toHaveLength(1);
  });

  test('a read that a newer one overtook is dropped', async () => {
    const ctl = shown();
    const older = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(older.promise);
    const first = ctl.load(PATH);
    api.getIssues.mockResolvedValueOnce(page([issue(2)]));
    await ctl.load(PATH);
    older.resolve(page([issue(1)]));
    await first;
    expect(ctl.repoData(PATH).items.map((item) => item.number)).toEqual([2]);
  });

  test('a read of a repository that was replaced meanwhile is dropped', async () => {
    const ctl = shown();
    const late = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(late.promise);
    const first = ctl.load(PATH);
    const old = ctl.repoData(PATH);
    ctl.state.repos.set(PATH, ctl.repoData('/elsewhere'));
    late.resolve(page([issue(1)]));
    await first;
    expect(old.loading).toBe(true);
    expect(old.items).toEqual([]);
    expect(ctl.repoData(PATH).items).toEqual([]);
  });
});
