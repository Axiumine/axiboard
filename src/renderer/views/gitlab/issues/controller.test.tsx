// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab Issues view's controller: reading the list a page at a time, keeping it while it is fresh, the filter, the
// page that is open, and the sessions filed under its issues.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { defaultFilter } from '../../../../../shared/src/gitlab-issue-filter';
import { PATH, PROJECT, TARGET, flush, head, issue, makeCtl, setUpWorld, tearDownWorld, timeline } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { ISSUES_STALE_MS, IssuesController, issuesController, resetIssuesControllers } from './controller';
import { callsOf } from '../../../../../testing/must';
import { wantedGitlabIssues } from '../../issues/wanted-issue';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  vi.useRealTimers();
  tearDownWorld();
});

const page = (items: unknown[], extra: Record<string, unknown> = {}) => ({ ok: true, items, nextPage: null, openCount: 3, closedCount: 5, page: 1, ...extra });

describe('opening the view', () => {
  test('names the project, reads the list for the default filter and the sessions started on issues', async () => {
    world.api.getGitlabIssues.mockResolvedValue(page([issue(1), issue(2)], { nextPage: 2 }));
    world.api.getProjectPlan.mockResolvedValue({
      links: [
        { file: 'gitlab-issues', itemText: 'acme/widgets#1', sessionId: 's1', kind: 'started', at: 'x' },
        { file: 'issues', itemText: 'a/b#1', sessionId: 's2', kind: 'started', at: 'x' },
      ],
    });
    const ctl = new IssuesController(PROJECT, PATH);
    await ctl.open(TARGET);
    await flush();
    expect(world.api.getGitlabIssues).toHaveBeenCalledExactlyOnceWith('p1', PATH, { remote: 'origin', filter: defaultFilter(), page: 1, maxAge: ISSUES_STALE_MS });
    expect(ctl.data).toMatchObject({ target: TARGET, openCount: 3, closedCount: 5, nextPage: 2, page: 1, loading: false, error: null });
    expect(ctl.data.items.map((item) => item.number)).toEqual([1, 2]);
    expect(ctl.data.links.map((link) => link.itemText)).toEqual(['acme/widgets#1']);
  });

  test('a list that is fresh is not read again, one that is old, or that failed, is', async () => {
    vi.useFakeTimers();
    const ctl = new IssuesController(PROJECT, PATH);
    await ctl.open(TARGET);
    await ctl.open(TARGET);
    expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ISSUES_STALE_MS + 1);
    await ctl.open(TARGET);
    expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(2);
    world.api.getGitlabIssues.mockResolvedValueOnce({ error: 'Broke' });
    await ctl.load();
    expect(ctl.data.error).toBe('Broke');
    await ctl.loadShown();
    expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(4);
    expect(ctl.data.error).toBeNull();
  });

  test('a list that is being read is not read twice', async () => {
    const ctl = new IssuesController(PROJECT, PATH);
    ctl.data.loading = true;
    await ctl.loadShown();
    expect(world.api.getGitlabIssues).not.toHaveBeenCalled();
  });

  test('another remote is another project: what was read is forgotten, the sessions kept', async () => {
    world.api.getGitlabIssues.mockResolvedValue(page([issue(1)]));
    const ctl = new IssuesController(PROJECT, PATH);
    await ctl.open(TARGET);
    ctl.data.links = [{ file: 'gitlab-issues', itemText: 'x#1', sessionId: 's', kind: 'started', at: 'x' }];
    ctl.data.view = { kind: 'issue', number: 1 };
    world.api.getProjectPlan.mockRejectedValue(new Error('no plan'));
    world.api.getGitlabIssues.mockResolvedValue(page([issue(9)]));
    await ctl.open({ ...TARGET, remote: 'fork', path: 'ann/widgets' });
    await flush();
    expect(world.api.getGitlabIssues).toHaveBeenLastCalledWith('p1', PATH, { remote: 'fork', filter: defaultFilter(), page: 1, maxAge: ISSUES_STALE_MS });
    expect(ctl.data.items.map((item) => item.number)).toEqual([9]);
    expect(ctl.data.view).toEqual({ kind: 'list' });
    expect(ctl.data.links).toEqual([]);
  });

  test('a read of the remote that was left, still on its way, is dropped when it arrives', async () => {
    const ctl = new IssuesController(PROJECT, PATH);
    let release: (value: unknown) => void = () => {};
    world.api.getGitlabIssues.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const slow = ctl.open(TARGET);
    world.api.getGitlabIssues.mockResolvedValueOnce(page([issue(9)]));
    await ctl.open({ ...TARGET, remote: 'fork', path: 'ann/widgets' });
    release(page([issue(1)]));
    await slow;
    expect(ctl.data.items.map((item) => item.number)).toEqual([9]);
  });

  test('a plan that cannot be read, or has no links, is no sessions', async () => {
    world.api.getProjectPlan.mockResolvedValue(null);
    const ctl = new IssuesController(PROJECT, PATH);
    ctl.data.links = [{ file: 'gitlab-issues', itemText: 'x#1', sessionId: 's', kind: 'started', at: 'x' }];
    await ctl.open(TARGET);
    await flush();
    expect(ctl.data.links).toEqual([]);
  });

  test('the same controller serves a repository while the app runs', () => {
    const first = issuesController(PROJECT, PATH);
    expect(issuesController(PROJECT, PATH)).toBe(first);
    expect(issuesController(PROJECT, '/code/other')).not.toBe(first);
    resetIssuesControllers();
    expect(issuesController(PROJECT, PATH)).not.toBe(first);
  });
});

describe('the pages of the list', () => {
  test('the next page is added to the list, without the issues it already holds', async () => {
    const ctl = makeCtl({ items: [issue(1), issue(2)], nextPage: 2, page: 1, openCount: 9 });
    world.api.getGitlabIssues.mockResolvedValue(page([issue(2), issue(3)], { nextPage: null, page: 2, openCount: null }));
    await ctl.load({ more: true });
    expect(world.api.getGitlabIssues).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', filter: defaultFilter(), page: 2 });
    expect(ctl.data.items.map((item) => item.number)).toEqual([1, 2, 3]);
    expect(ctl.data).toMatchObject({ nextPage: null, page: 2, openCount: 9 });
  });

  test('there is no next page to read when GitLab gave none', async () => {
    const ctl = makeCtl({ nextPage: null });
    await ctl.load({ more: true });
    expect(world.api.getGitlabIssues).not.toHaveBeenCalled();
  });

  test('a page that cannot be read keeps what was read, and says why', async () => {
    const ctl = makeCtl({ items: [issue(1)], nextPage: 2 });
    world.api.getGitlabIssues.mockResolvedValue({ ok: false });
    await ctl.load({ more: true });
    expect(ctl.data.error).toBe('Could not read the issues.');
    expect(ctl.data.items).toHaveLength(1);
  });

  test('an answer without items, counts or a page is an empty first page', async () => {
    const ctl = makeCtl({ items: [issue(1)], openCount: 4 });
    world.api.getGitlabIssues.mockResolvedValue({ ok: true });
    await ctl.load();
    expect(ctl.data).toMatchObject({ items: [], openCount: null, closedCount: null, nextPage: null, page: 1 });
  });

  test('a read that a newer one overtook is dropped', async () => {
    const ctl = makeCtl();
    let release: (value: unknown) => void = () => {};
    world.api.getGitlabIssues.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const slow = ctl.load();
    world.api.getGitlabIssues.mockResolvedValueOnce(page([issue(5)]));
    await ctl.load();
    release(page([issue(6)]));
    await slow;
    expect(ctl.data.items.map((item) => item.number)).toEqual([5]);
  });

  test('without a project yet, the calls name no remote', async () => {
    const ctl = new IssuesController(PROJECT, PATH);
    expect(ctl.opts({ a: 1 })).toEqual({ a: 1 });
    await ctl.load();
    expect(world.api.getGitlabIssues).toHaveBeenCalledWith('p1', PATH, { filter: defaultFilter(), page: 1 });
  });
});

describe('the filter and the pages', () => {
  test('another filter empties the list and reads it again', async () => {
    const ctl = makeCtl({ items: [issue(1)] });
    ctl.setFilter({ ...defaultFilter(), labels: ['bug'] });
    expect(ctl.data.items).toEqual([]);
    await flush();
    expect(world.api.getGitlabIssues).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', filter: { ...defaultFilter(), labels: ['bug'] }, page: 1 });
    ctl.setState('closed');
    await flush();
    expect(ctl.data.filter).toMatchObject({ state: 'closed', labels: ['bug'] });
  });

  test('refresh reads again what is on screen: the list, or the open issue', async () => {
    const ctl = makeCtl();
    ctl.refresh();
    await flush();
    expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(1);
    ctl.data.view = { kind: 'issue', number: 7 };
    ctl.refresh();
    await flush();
    expect(world.api.getGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', number: 7, page: 1 });
  });

  test('going to a page shows it and reads what it needs; the notice goes', async () => {
    const ctl = makeCtl();
    const seen = vi.fn();
    const stop = ctl.subscribe(seen);
    ctl.notice({ kind: 'ok', text: 'Saved' });
    expect(ctl.data.notice).toEqual({ kind: 'ok', text: 'Saved' });
    ctl.go({ kind: 'issue', number: 7 });
    expect(ctl.data).toMatchObject({ view: { kind: 'issue', number: 7 }, notice: null });
    await flush();
    expect(world.api.getGitlabIssue).toHaveBeenCalledTimes(1);
    ctl.go({ kind: 'new' });
    await flush();
    expect(world.api.getGitlabIssueTemplates).toHaveBeenCalledTimes(1);
    ctl.data.loadedAt = 0;
    ctl.go({ kind: 'list' });
    await flush();
    expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(1);
    stop();
    const count = callsOf(seen).length;
    ctl.bump();
    expect(seen).toHaveBeenCalledTimes(count);
    expect(ctl.getVersion()).toBeGreaterThan(0);
  });

  test("an issue's page is made once, and the next ones are its own", () => {
    const ctl = makeCtl();
    const detail = ctl.detailOf(7);
    expect(ctl.detailOf(7)).toBe(detail);
    expect(ctl.detailOf(8)).not.toBe(detail);
  });
});

test('the issue asked for from elsewhere, before the view was open, is shown in place of the list, once, and said to be closed when it is', async () => {
  const onGone = vi.fn();
  world.api.getGitlabIssue.mockResolvedValue({ ok: true, issue: head({ state: 'CLOSED' }), timeline: timeline() });
  wantedGitlabIssues.want('p1', PATH, { number: 7, onGone });
  const ctl = new IssuesController(PROJECT, PATH);
  await ctl.open(TARGET);
  await flush();
  expect(ctl.data.view).toEqual({ kind: 'issue', number: 7 });
  expect(world.api.getGitlabIssue).toHaveBeenCalledExactlyOnceWith('p1', PATH, { remote: 'origin', number: 7, page: 1 });
  expect(world.api.getGitlabIssues).toHaveBeenCalledTimes(1);
  expect(onGone).toHaveBeenCalledTimes(1);
  expect(ctl.data.notice).toEqual({ kind: 'error', text: '#7 is no longer open.' });
  ctl.data.view = { kind: 'list' };
  await ctl.open(TARGET);
  expect(ctl.data.view).toEqual({ kind: 'list' });
  // Left before it was read: its page is not on screen any more to say it.
  for (const view of [{ kind: 'list' }, { kind: 'issue', number: 8 }] as const) {
    ctl.data.notice = null;
    wantedGitlabIssues.want('p1', PATH, { number: 7, onGone });
    const opening = ctl.open(TARGET);
    ctl.data.view = view;
    await opening;
    await flush();
    expect(ctl.data.notice).toBeNull();
  }
});
