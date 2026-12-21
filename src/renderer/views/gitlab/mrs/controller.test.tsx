// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Merge Requests view's controller: reading the list, paging, filters, which page is open, the remote it follows, and
// one controller for each project and folder.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, PROJECT, TARGET, flush, makeCtl, row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { MRS_STALE_MS, MrsController, mrsController, resetMrsControllers } from './controller';
import * as detail from './mr-controller';
import { callsOf } from '../../../../../testing/must';

let world: World;
beforeEach(() => { world = setUpWorld(); });
afterEach(() => { tearDownWorld(); vi.restoreAllMocks(); });

const page = (items = [row(1), row(2)], extra: Record<string, unknown> = {}) => ({
  ok: true, items, counts: { opened: 2, merged: 5, closed: 1, all: 8 }, nextPage: null, decorated: true, remotes: [{ name: 'origin', slug: 'acme/widgets' }], ...extra,
});

describe('reading the list', () => {
  test('opening reads the list for the remote the tab shows, and the sessions filed under the merge requests', async () => {
    world.api.getGitlabMergeRequests.mockResolvedValue(page());
    world.api.getProjectPlan.mockResolvedValue({ links: [{ file: 'gitlab-mrs', itemText: 'acme/widgets!1', sessionId: 's', kind: 'started', at: 'now' }] });
    const { ctl } = makeCtl({ loadedAt: 0 });
    await ctl.open();
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', state: 'opened', page: 1 });
    expect(ctl.data.items.map(item => item.iid)).toEqual([1, 2]);
    expect(ctl.data.counts).toEqual({ opened: 2, merged: 5, closed: 1, all: 8 });
    expect([ctl.data.decorated, ctl.data.remotes.length, ctl.data.loading, ctl.data.error]).toEqual([true, 1, false, null]);
    expect(ctl.data.links).toHaveLength(1);
  });

  test('a list that is fresh is not read again, a stale one or one that failed is', async () => {
    const { ctl } = makeCtl();
    await ctl.open();
    expect(world.api.getGitlabMergeRequests).not.toHaveBeenCalled();
    ctl.data.loadedAt = Date.now() - MRS_STALE_MS - 1;
    await ctl.open();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(1);
    world.api.getGitlabMergeRequests.mockResolvedValue({ error: 'Nope' });
    await ctl.load();
    expect(ctl.data.error).toBe('Nope');
    await ctl.open();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(3);
    ctl.data.loading = true;
    await ctl.open();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(3);
  });

  test('a failure without words, and no sessions known, are told plainly', async () => {
    world.api.getGitlabMergeRequests.mockResolvedValue({ ok: false });
    world.api.getProjectPlan.mockRejectedValue(new Error('x'));
    const { ctl } = makeCtl({ loadedAt: 0 });
    await ctl.open();
    await flush();
    expect(ctl.data.error).toBe('Could not read the merge requests.');
    expect(ctl.data.links).toEqual([]);
    world.api.getProjectPlan.mockResolvedValue(null);
    await ctl.open();
    await flush();
    expect(ctl.data.links).toEqual([]);
  });

  test('more reads the next page and adds the merge requests it has not got', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequests.mockResolvedValueOnce(page([row(1), row(2)], { nextPage: 2 }));
    await ctl.load();
    world.api.getGitlabMergeRequests.mockResolvedValueOnce({ ok: true, items: [row(2), row(3)], nextPage: null });
    await ctl.load({ more: true });
    expect(world.api.getGitlabMergeRequests).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', state: 'opened', page: 2 });
    expect(ctl.data.items.map(item => item.iid)).toEqual([1, 2, 3]);
    expect(ctl.data.nextPage).toBeNull();
    expect(ctl.data.counts.opened).toBe(2);
    expect(ctl.data.remotes).toHaveLength(1);
    world.api.getGitlabMergeRequests.mockResolvedValueOnce({ ok: true });
    await ctl.load();
    expect(ctl.data.items).toEqual([]);
  });

  test('more with no next page stays on its page', async () => {
    const { ctl } = makeCtl();
    ctl.data.page = 4;
    await ctl.load({ more: true });
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledWith('p1', PATH, expect.objectContaining({ page: 4 }));
  });

  test('an answer that comes after a newer read, or after another project took its place, is dropped', async () => {
    const { ctl } = makeCtl();
    let resolveFirst: (value: unknown) => void = () => {};
    world.api.getGitlabMergeRequests.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    const first = ctl.load();
    world.api.getGitlabMergeRequests.mockResolvedValueOnce(page([row(9)]));
    await ctl.load();
    resolveFirst(page([row(1)]));
    await first;
    expect(ctl.data.items.map(item => item.iid)).toEqual([9]);
    world.api.getGitlabMergeRequests.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    const slow = ctl.load();
    ctl.retarget({ ...TARGET, remote: 'upstream' });
    resolveFirst(page([row(5)]));
    await slow;
    expect(ctl.data.items).toEqual([]);
  });
});

describe('what the list is asked for', () => {
  test('a filter reads the list again from its first page, with what it names', async () => {
    const { ctl } = makeCtl();
    ctl.data.items = [row(1)];
    ctl.setFilters({ author: 'ann', labels: ['bug'] });
    await flush();
    expect(ctl.data.items).toEqual([]);
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', state: 'opened', page: 1, author: 'ann', labels: ['bug'] });
  });

  test('another state is read, the same one is not', async () => {
    const { ctl } = makeCtl();
    ctl.setState('opened');
    expect(world.api.getGitlabMergeRequests).not.toHaveBeenCalled();
    ctl.setState('merged');
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledWith('p1', PATH, expect.objectContaining({ state: 'merged' }));
  });

  test('clearing takes every filter off and keeps the state', async () => {
    const { ctl } = makeCtl();
    ctl.data.filters = { ...ctl.data.filters, state: 'closed', author: 'ann', search: 'x' };
    ctl.clear();
    await flush();
    expect(ctl.data.filters).toMatchObject({ state: 'closed', author: '', search: '' });
  });
});

describe('the place', () => {
  test('refresh reads the list, or the open merge request', async () => {
    const { ctl } = makeCtl();
    ctl.refresh();
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(1);
    const loadMr = vi.spyOn(detail, 'loadMr').mockResolvedValue(undefined);
    ctl.data.view = { kind: 'mr', iid: 7 };
    ctl.refresh();
    expect(loadMr).toHaveBeenCalledWith(ctl, 7);
  });

  test('going to a page clears the line over the view and reads what the page needs', async () => {
    const { ctl } = makeCtl();
    const loadMr = vi.spyOn(detail, 'loadMr').mockResolvedValue(undefined);
    const openNewMr = vi.spyOn(detail, 'openNewMr').mockResolvedValue(undefined);
    ctl.notice({ kind: 'error', text: 'x' });
    ctl.go({ kind: 'mr', iid: 3 });
    expect([ctl.data.view, ctl.data.notice, loadMr.mock.calls.length]).toEqual([{ kind: 'mr', iid: 3 }, null, 1]);
    ctl.go({ kind: 'new' });
    expect(openNewMr).toHaveBeenCalledWith(ctl);
    ctl.go({ kind: 'list' });
    await flush();
    expect(ctl.data.view).toEqual({ kind: 'list' });
  });

  test('a page of a merge request is made when asked for, and kept', () => {
    const { ctl } = makeCtl();
    const detailOf = ctl.detailOf(5);
    expect(ctl.detailOf(5)).toBe(detailOf);
    expect(ctl.data.details.size).toBe(1);
  });

  test('listeners hear every change, and stop hearing when they unsubscribe', () => {
    const { ctl } = makeCtl();
    const heard = vi.fn();
    const stop = ctl.subscribe(heard);
    ctl.bump();
    stop();
    ctl.bump();
    expect([callsOf(heard).length, ctl.getVersion()]).toEqual([1, 2]);
  });
});

describe('one controller for each project and folder', () => {
  beforeEach(resetMrsControllers);

  test('is made once and kept, and follows the remote the tab shows', () => {
    const ctl = mrsController(PROJECT, PATH, TARGET);
    expect(mrsController(PROJECT, PATH, TARGET)).toBe(ctl);
    expect(mrsController(PROJECT, '/code/other', TARGET)).not.toBe(ctl);
    ctl.data.items = [row(1)];
    expect(mrsController(PROJECT, PATH, TARGET).data.items).toHaveLength(1);
    const again = mrsController(PROJECT, PATH, { ...TARGET, remote: 'upstream' });
    expect([again, again.remote, again.data.items]).toEqual([ctl, 'upstream', []]);
    expect(new MrsController(PROJECT, PATH, TARGET).remote).toBe('origin');
  });
});
