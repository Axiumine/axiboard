// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's controller: the repositories, the shown one's query and page of issues, which page is open,
// against a canned window.api and a page-deps made of stand-ins.
// Run: npx vitest run src/renderer/views/issues/controller.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { deferred } from '../../../../testing/test-dom';
import { api, deps, flush, issue, lastQuery, page, PATH, project, shown, setUpIssuesControllerWorld, world } from '../../../../testing/issues-controller-world';
import { IssuesController } from './controller';
import { issuesTabState } from './model';
import type { IssuesAnswer } from './model';
import { wantedIssues } from './wanted-issue';

setUpIssuesControllerWorld();

describe('open', () => {
  test("reads the repositories, then the shown one's list, and is ready", async () => {
    const ctl = new IssuesController(project);
    expect(ctl.ready).toBe(false);
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledWith(project, ctl.state);
    expect(ctl.ready).toBe(true);
    expect(api.getIssues).toHaveBeenCalledWith('p1', PATH, { query: 'is:open', maxAge: 60_000 });
    expect(ctl.repoData(PATH).items.map((item) => item.number)).toEqual([1]);
  });

  test('reads the sessions filed under issues, and an unreadable plan holds none', async () => {
    const link = { file: 'issues', itemText: 'acme/widgets#1', sessionId: 's1', kind: 'start', at: '2026-01-01' };
    api.getProjectPlan.mockResolvedValue({ links: [link] });
    const ctl = new IssuesController(project);
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([link]);
    api.getProjectPlan.mockResolvedValue({});
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
    api.getProjectPlan.mockResolvedValue(null);
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
    api.getProjectPlan.mockRejectedValue(new Error('Broke'));
    await ctl.open();
    await flush();
    expect(ctl.state.links).toEqual([]);
  });

  test('reads the repositories only when the folders are not the ones it knows', async () => {
    const ctl = new IssuesController(project);
    await ctl.open();
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(1);
    world.repositories = [{ path: PATH }, { path: '/code/gadgets' }];
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(2);
    world.repositories = [{ path: PATH }, { path: '/code/other' }];
    await ctl.open();
    expect(deps.loadRepositories).toHaveBeenCalledTimes(3);
  });

  test('draws again once the repositories are in', async () => {
    const ctl = new IssuesController(project);
    const versions: number[] = [];
    ctl.subscribe(() => versions.push(ctl.getVersion()));
    await ctl.open();
    expect(versions.length).toBeGreaterThan(1);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
  });
});

describe('selectedRepo', () => {
  test('is none before the repositories are read', () => {
    expect(new IssuesController(project).selectedRepo()).toBeNull();
  });

  test('is the one chosen, else the first', () => {
    const ctl = new IssuesController(project);
    ctl.state.repositories = [{ path: '/a' }, { path: '/b' }];
    expect(ctl.selectedRepo()?.path).toBe('/a');
    ctl.state.selectedRepo = '/b';
    expect(ctl.selectedRepo()?.path).toBe('/b');
    ctl.state.selectedRepo = '/gone';
    expect(ctl.selectedRepo()?.path).toBe('/a');
    ctl.state.repositories = [];
    expect(ctl.selectedRepo()).toBeNull();
  });
});

describe('repoData and detailOf', () => {
  test("a repository's data starts with the remote saved for it, and is made once", () => {
    deps.savedRemote.mockReturnValue('upstream');
    const ctl = new IssuesController(project);
    const data = ctl.repoData(PATH);
    expect(deps.savedRemote).toHaveBeenCalledWith('p1', PATH);
    expect(data.remote).toBe('upstream');
    expect(ctl.repoData(PATH)).toBe(data);
    expect(deps.savedRemote).toHaveBeenCalledTimes(1);
  });

  test("an issue's page is made when first asked for, and kept", () => {
    const ctl = new IssuesController(project);
    const detail = ctl.detailOf(PATH, 4);
    expect(detail.head).toBeNull();
    expect(ctl.detailOf(PATH, 4)).toBe(detail);
    expect(ctl.detailOf(PATH, 5)).not.toBe(detail);
    expect(ctl.repoData(PATH).details.get(4)).toBe(detail);
  });

  test("the state is the project's own", () => {
    expect(new IssuesController(project).state).toBe(issuesTabState('p1'));
  });
});

describe('subscribe', () => {
  test('listeners hear every bump until they leave', () => {
    const ctl = new IssuesController(project);
    const heard = vi.fn();
    const leave = ctl.subscribe(heard);
    const before = ctl.getVersion();
    ctl.bump();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ctl.getVersion()).toBe(before + 2);
    leave();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a listener that leaves while it is told does not stop the others hearing', () => {
    const ctl = new IssuesController(project);
    const second = vi.fn();
    const leave = ctl.subscribe(() => leave());
    ctl.subscribe(second);
    ctl.bump();
    ctl.bump();
    expect(second).toHaveBeenCalledTimes(2);
  });
});

describe('pickRepo', () => {
  test('shows the repository and reads its list', async () => {
    const ctl = new IssuesController(project);
    ctl.state.repositories = [{ path: '/a' }, { path: '/b' }];
    const heard = vi.fn();
    ctl.subscribe(heard);
    ctl.pickRepo('/b');
    expect(ctl.state.selectedRepo).toBe('/b');
    expect(heard).toHaveBeenCalled();
    await flush();
    expect(api.getIssues).toHaveBeenCalledWith('p1', '/b', { query: 'is:open', maxAge: 60_000 });
  });
});

describe('setQuery', () => {
  test('the same query of a list that was read is not read again', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    api.getIssues.mockClear();
    ctl.setQuery(PATH, 'is:open');
    await flush();
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('the same query of a list that was not read is read', async () => {
    const ctl = shown();
    ctl.setQuery(PATH, 'is:open');
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('another query clears what was read, which is of the other one, and reads', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    const data = ctl.repoData(PATH);
    const next = deferred<IssuesAnswer>();
    api.getIssues.mockReturnValueOnce(next.promise);
    ctl.setQuery(PATH, 'is:closed label:bug');
    expect(data.query).toBe('is:closed label:bug');
    expect(data.items).toEqual([]);
    expect(data.loadedAt).toBe(0);
    expect(lastQuery()).toEqual({ query: 'is:closed label:bug' });
    next.resolve(page([issue(8)]));
    await flush();
    expect(data.items.map((item) => item.number)).toEqual([8]);
  });

  test('resetQuery goes back to the open issues', async () => {
    const ctl = shown();
    ctl.repoData(PATH).query = 'is:closed';
    ctl.resetQuery(PATH);
    expect(ctl.repoData(PATH).query).toBe('is:open');
    await flush();
    expect(lastQuery()).toEqual({ query: 'is:open' });
  });
});

describe('setRemote', () => {
  test('saves the remote and reads the repository again, from nothing, for the same query', async () => {
    const ctl = shown();
    await ctl.load(PATH);
    const old = ctl.repoData(PATH);
    old.query = 'is:closed';
    ctl.setRemote(PATH, 'upstream');
    expect(deps.saveRemote).toHaveBeenCalledWith('p1', PATH, 'upstream');
    const fresh = ctl.repoData(PATH);
    expect(fresh).not.toBe(old);
    expect(fresh).toMatchObject({ remote: 'upstream', query: 'is:closed', items: [], loadedAt: 0 });
    expect(lastQuery()).toEqual({ remote: 'upstream', query: 'is:closed' });
    await flush();
    expect(ctl.repoData(PATH).items.map((item) => item.number)).toEqual([1]);
  });
});

describe('refresh, notice and go', () => {
  test('refresh reads the list again, or the issue that is open', async () => {
    const ctl = shown();
    ctl.refresh(PATH);
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    expect(api.getIssue).not.toHaveBeenCalled();
    ctl.repoData(PATH).page = { kind: 'issue', number: 3 };
    ctl.refresh(PATH);
    await flush();
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 3 });
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });

  test('notice puts a line over the view, or takes it off, and draws', () => {
    const ctl = shown();
    const heard = vi.fn();
    ctl.subscribe(heard);
    ctl.notice(PATH, { kind: 'ok', text: 'Done' });
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'ok', text: 'Done' });
    ctl.notice(PATH, null);
    expect(ctl.repoData(PATH).notice).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('go to an issue opens its page and reads it, and clears the line over the view', async () => {
    const ctl = shown();
    ctl.notice(PATH, { kind: 'error', text: 'Old' });
    ctl.go(PATH, { kind: 'issue', number: 6 });
    expect(ctl.repoData(PATH)).toMatchObject({ page: { kind: 'issue', number: 6 }, notice: null });
    await flush();
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 6 });
    expect(api.getIssues).not.toHaveBeenCalled();
  });

  test('go to the new issue opens its page and reads the templates', async () => {
    const ctl = shown();
    ctl.go(PATH, { kind: 'new' });
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'new' });
    await flush();
    expect(api.getIssueTemplates).toHaveBeenCalledTimes(1);
    expect(ctl.repoData(PATH).draft).not.toBeNull();
  });

  test('go to the list shows it, and reads it only when it is not fresh', async () => {
    const ctl = shown();
    ctl.repoData(PATH).page = { kind: 'issue', number: 6 };
    ctl.go(PATH, { kind: 'list' });
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'list' });
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    ctl.go(PATH, { kind: 'list' });
    await flush();
    expect(api.getIssues).toHaveBeenCalledTimes(1);
  });
});

describe('the issue asked for from elsewhere, before the view was open', () => {
  const read = (state: 'OPEN' | 'CLOSED') => ({ ok: true, issue: { number: 7, state } });
  const onGone = vi.fn();

  test.each(['OPEN', 'CLOSED'] as const)('is shown in place of the list, once (%s)', async (state) => {
    api.getIssue.mockResolvedValue(read(state));
    wantedIssues.want('p1', PATH, { number: 7, onGone });
    const ctl = new IssuesController(project);
    await ctl.open();
    await flush();
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'issue', number: 7 });
    expect(api.getIssue).toHaveBeenCalledTimes(1);
    expect(api.getIssues).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledTimes(state === 'OPEN' ? 0 : 1);
    expect(ctl.repoData(PATH).notice).toEqual(state === 'OPEN' ? null : { kind: 'error', text: '#7 is no longer open.' });
    ctl.repoData(PATH).page = { kind: 'list' };
    await ctl.open();
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'list' });
  });

  test('is not spoken of on another page, and waits while there is no repository', async () => {
    wantedIssues.want('p1', PATH, { number: 7, onGone });
    world.repositories = [];
    await new IssuesController(project).open();
    expect(api.getIssue).not.toHaveBeenCalled();
    const ctl = shown();
    for (const view of [{ kind: 'list' }, { kind: 'issue', number: 8 }] as const) {
      const answer = deferred<ReturnType<typeof read>>();
      api.getIssue.mockReturnValue(answer.promise);
      wantedIssues.want('p1', PATH, { number: 7, onGone });
      await ctl.open();
      expect(ctl.repoData(PATH).page).toEqual({ kind: 'issue', number: 7 });
      ctl.repoData(PATH).page = view;
      answer.resolve(read('CLOSED'));
      await flush();
      expect(ctl.repoData(PATH).notice).toBeNull();
    }
    expect(onGone).toHaveBeenCalledTimes(2);
  });
});

test('the remote main read from is named by what is written after, whatever is chosen meanwhile; one that was chosen stays', async () => {
  api.getIssues.mockResolvedValue(page([issue(1)], { remote: 'upstream' }));
  const ctl = shown();
  await ctl.load(PATH);
  expect(ctl.repoData(PATH).remote).toBe('upstream');
  api.getIssues.mockResolvedValue(page([issue(1)], { remote: 'origin' }));
  await ctl.load(PATH);
  expect(ctl.repoData(PATH).remote).toBe('upstream');
});
