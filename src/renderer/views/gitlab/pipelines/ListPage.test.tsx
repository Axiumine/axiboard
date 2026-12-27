// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pipelines list: its states (reading, failed, empty), its rows, its filters and its pager.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { BASE, flush, listOf, makeStore, nth, pick, pipeline, renderLive, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { ListPage } from './ListPage';
import type { PipelinesStore } from './store';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(tearDownApi);

async function draw(
  items = [pipeline(2001), pipeline(2002, { status: 'running', name: 'Nightly', mrIid: 12, ref: 'refs/merge-requests/12/head', user: null, duration: null, finishedAt: null }), pipeline(2003, { iid: null, status: 'pending', updatedAt: null, duration: null, startedAt: null, finishedAt: null })],
  extra = {},
) {
  api.getGitlabPipelines.mockResolvedValue({ ok: true, ...listOf(items, extra) });
  const view = renderLive(store, () => <ListPage store={store} base={BASE} />);
  await store.loadList();
  await flush();
  return view;
}

describe('states', () => {
  test('it says it is reading, then shows the rows', async () => {
    const view = renderLive(store, () => <ListPage store={store} base={BASE} />);
    expect(view.container.textContent).toContain('Reading the pipelines…');
    await draw();
    expect(view.container.querySelectorAll('.act-run')).toHaveLength(3);
    expect(view.container.querySelector('.act-count')?.textContent).toContain('3 pipelines');
  });

  test('a read that failed says why, and tries again', async () => {
    api.getGitlabPipelines.mockResolvedValueOnce({ error: 'GitLab does not know this project.', code: 'not-found' });
    const view = renderLive(store, () => <ListPage store={store} base={BASE} />);
    await store.loadList();
    await flush();
    expect(view.container.querySelector('.git-empty-title')?.textContent).toBe('Not found on GitLab');
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(2);
  });

  test('an empty list says so, and says so differently when filters are on', async () => {
    const view = await draw([]);
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe('There are no pipelines yet.');
    act(() => {
      store.filters = { ...store.filters, status: 'failed' };
      store.bump();
    });
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe('No pipeline matches these filters.');
  });

  test('a failed read of a list that is on screen keeps the rows and says why under the count', async () => {
    const view = await draw([pipeline(2001)], {});
    api.getGitlabPipelines.mockResolvedValueOnce({ error: 'Slow down', code: 'rate-limited' });
    await store.loadList(true);
    await flush();
    expect(view.container.querySelectorAll('.act-run')).toHaveLength(1);
    expect(view.container.querySelector('.act-count')?.textContent).toContain('Slow down');
    expect(view.container.querySelector('.act-count')?.textContent).toContain('1 pipeline,'.slice(0, 10));
  });
});

describe('rows', () => {
  test('a row says what ran, for whom, how long, and a merge request pipeline links to its merge request', async () => {
    const view = await draw();
    const rows = [...view.container.querySelectorAll<HTMLElement>('.act-run')];
    const [first, second, third] = [nth(rows, 0), nth(rows, 1), nth(rows, 2)];
    expect(third.querySelector('.act-run-title')?.textContent).toBe('Pipeline #2003');
    expect(third.querySelector('.act-run-when')?.textContent).toContain('not started');
    expect(first.querySelector('.act-run-title')?.textContent).toBe('Pipeline #1001');
    expect(first.querySelector('.act-run-meta')?.textContent).toContain('Push');
    expect(first.querySelector('.act-run-meta')?.textContent).toContain('started by Ann Lee');
    expect(first.querySelector('.act-branch')?.textContent).toBe('main');
    expect(second.querySelector('.act-run-title')?.textContent).toBe('Nightly');
    expect(second.querySelector('.act-branch')?.textContent).toBe('!12');
    expect(second.querySelector('.act-run-meta')?.textContent).not.toContain('started by');
    expect(first.querySelector('[data-act="open-mr"]')).toBeNull();
    expect(second.querySelector('.act-run-branch')?.textContent).toBe('!12');
    expect(second.querySelectorAll('[data-act="open-mr"]')).toHaveLength(1);
    expect(second.querySelector('.act-branch [data-act="open-mr"]')).not.toBeNull();
    fireEvent.click(pick(second, '[data-act="open-mr"]'));
    expect(api.openExternal).toHaveBeenCalledWith(`${BASE}/-/merge_requests/12`);
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('a click opens the pipeline, Enter on the row too, Enter on something inside it does not', async () => {
    const view = await draw();
    const row = pick(view.container, '.act-run[data-pipeline="2002"]');
    fireEvent.keyDown(pick(row, '[data-act="open-mr"]'), { key: 'Enter' });
    expect(store.page).toEqual({ kind: 'list' });
    fireEvent.keyDown(row, { key: 'x' });
    expect(store.page).toEqual({ kind: 'list' });
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(store.page).toEqual({ kind: 'pipeline', id: 2002 });
    store.page = { kind: 'list' };
    fireEvent.click(pick(view.container, '.act-run[data-pipeline="2001"]'));
    expect(store.page).toEqual({ kind: 'pipeline', id: 2001 });
  });

  test('the button of a row opens the pipeline on GitLab and does not open the page', async () => {
    const view = await draw();
    fireEvent.click(pick(view.container, '[data-act="open-web"]'));
    expect(api.openExternal).toHaveBeenCalledWith(`${BASE}/-/pipelines/2001`);
    expect(store.page).toEqual({ kind: 'list' });
  });
});

describe('filters and pages', () => {
  test('a list of the filters applies at once, a typed one on Enter or when left, and only when it changed', async () => {
    const view = await draw();
    api.getGitlabPipelines.mockClear();
    fireEvent.change(screen.getByLabelText('Any status'), { target: { value: 'failed' } });
    expect(api.getGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ status: 'failed', page: 1 }));
    fireEvent.change(screen.getByLabelText('Any source'), { target: { value: 'push' } });
    expect(store.filters.source).toBe('push');
    const ref = screen.getByLabelText('Branch or tag');
    fireEvent.change(ref, { target: { value: 'dev' } });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(ref, { key: 'a' });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(ref, { key: 'Enter' });
    expect(store.filters.ref).toBe('dev');
    const user = screen.getByLabelText('Username');
    fireEvent.change(user, { target: { value: 'ann' } });
    fireEvent.blur(user);
    expect(store.filters.username).toBe('ann');
    const calls = api.getGitlabPipelines.mock.calls.length;
    fireEvent.blur(screen.getByLabelText('Username'));
    expect(api.getGitlabPipelines.mock.calls).toHaveLength(calls);
    await flush();
    expect(view.container.querySelector('[data-act="clear-filter"]')).not.toBeNull();
    fireEvent.click(screen.getByText('Clear filters'));
    expect(store.filters).toEqual({ status: '', ref: '', source: '', username: '' });
    await flush();
    expect(screen.getByLabelText('Branch or tag')).toHaveValue('');
  });

  test('the pager reads the next page and the one before', async () => {
    await draw([pipeline(2001)], { page: 2, nextPage: 3 });
    expect(screen.getByText('Page 2')).toBeTruthy();
    expect(document.querySelector('.act-count')?.textContent).toContain('page 2');
    api.getGitlabPipelines.mockClear();
    api.getGitlabPipelines.mockResolvedValue({ ok: true, ...listOf([pipeline(2001)], { page: 3, nextPage: null }) });
    fireEvent.click(screen.getByText('Next'));
    expect(store.listPage).toBe(3);
    await flush();
    expect(screen.getByText('Next')).toBeDisabled();
    fireEvent.click(screen.getByText('Previous'));
    expect(store.listPage).toBe(2);
    await flush();
  });

  test('the head reads again and opens "Run pipeline"', async () => {
    await draw();
    api.getGitlabPipelines.mockClear();
    fireEvent.click(screen.getByLabelText('Read again'));
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Run pipeline'));
    expect(store.dialog).toEqual({ kind: 'run' });
    await flush();
  });
});
