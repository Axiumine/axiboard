// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's controller on its own, against a canned window.api and stand-ins for the views it calls:
// actApi, the data helpers, the polling delay and the controller's state.
// Run: npx vitest run src/renderer/views/actions/tab/controller.coverage-a.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { pageDeps } from '../page-deps';
import { ACT_BACKGROUND_POLL_MS, ACT_LIST_POLL_MS, ACT_RUN_POLL_MS, actApi, actEntry, actPollDelay, actRemoteOpts, actRepoData, actRunsKey, actTabState, actWorkflow, resetActionsTabState } from './controller';
import type { Page, RepoData } from './types';
import { OTHER, REPO, controllerHarness, started, workflow } from '../../../../../testing/actions-controller-harness';
import type { Api } from '../../../../../testing/actions-controller-harness';

const h = controllerHarness();
const win = window as unknown as { api?: Api };

describe('actApi', () => {
  test('answers what the preload does, and an error for a missing method, an empty answer or a throw', async () => {
    h.api.good = vi.fn(() => Promise.resolve({ ok: true }));
    h.api.empty = vi.fn(() => Promise.resolve(null));
    h.api.boom = vi.fn(() => Promise.reject(new Error('Broke')));
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a preload method may throw something that is not an Error
    h.api.plain = vi.fn(() => Promise.reject(404));
    h.api.silent = vi.fn(() => Promise.reject(new Error('')));
    expect(await actApi('good', 1, 2)).toEqual({ ok: true });
    expect(h.api.good).toHaveBeenCalledWith(1, 2);
    expect(await actApi('missing')).toEqual({ error: 'This version of Axiboard cannot do that.' });
    expect(await actApi('empty')).toEqual({ error: 'No answer from Axiboard.' });
    expect(await actApi('boom')).toEqual({ error: 'Broke' });
    expect(await actApi('plain')).toEqual({ error: '404' });
    expect(await actApi('silent')).toEqual({ error: 'Error' });
    delete win.api;
    expect(await actApi('good')).toEqual({ error: 'This version of Axiboard cannot do that.' });
  });
});

describe('the data helpers', () => {
  test('actEntry and actRepoData start empty, with the remote they are given', () => {
    expect(actEntry()).toEqual({ data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0 });
    const data = actRepoData();
    expect(data.remote).toBeNull();
    expect(data.page).toEqual({ kind: 'runs', workflowId: null });
    expect(actRepoData('upstream').remote).toBe('upstream');
  });

  test('actTabState is one per project, and resetting it stops its timer', () => {
    vi.useFakeTimers();
    const state = actTabState('p-a');
    expect(actTabState('p-a')).toBe(state);
    const tick = vi.fn();
    state.timer = setTimeout(tick, 1000) as unknown as NonNullable<typeof state.timer>;
    actTabState('p-b');
    resetActionsTabState();
    vi.advanceTimersByTime(2000);
    expect(tick).not.toHaveBeenCalled();
    expect(actTabState('p-a')).not.toBe(state);
  });

  test('actRunsKey names the page of runs, and nothing of the workflow on another page', () => {
    const data = actRepoData();
    data.query = '  fix ';
    data.pageNo = 3;
    expect(actRunsKey(data)).toBe('|fix|3');
    data.page = { kind: 'runs', workflowId: 12 };
    expect(actRunsKey(data)).toBe('12|fix|3');
    data.page = { kind: 'caches' };
    expect(actRunsKey(data)).toBe('|fix|3');
  });

  test('actWorkflow finds a workflow by id, or none', () => {
    const data = actRepoData();
    expect(actWorkflow(data, 11)).toBeNull();
    data.workflows.data = { workflows: [workflow(), workflow({ id: 12, name: 'Deploy' })], lockfile: false };
    expect(actWorkflow(data, '12')?.name).toBe('Deploy');
    expect(actWorkflow(data, 99)).toBeNull();
    expect(actWorkflow(data, null)).toBeNull();
  });

  test('actRemoteOpts adds the remote when there is one', () => {
    const data = actRepoData();
    expect(actRemoteOpts(data, { a: 1 })).toEqual({ a: 1 });
    expect(actRemoteOpts(data)).toEqual({});
    data.remote = 'upstream';
    expect(actRemoteOpts(data, { a: 1 })).toEqual({ remote: 'upstream', a: 1 });
  });
});

describe('actPollDelay', () => {
  const at = (page: Page, extra: Partial<RepoData> = {}): RepoData => ({ ...actRepoData(), page, ...extra });

  test('a nearly used up budget stops it', () => {
    expect(actPollDelay(at({ kind: 'runs', workflowId: null }, { rate: { remaining: 10 } }))).toBeNull();
    expect(actPollDelay(at({ kind: 'runs', workflowId: null }, { rate: { remaining: 4000 } }))).toBe(ACT_LIST_POLL_MS);
  });

  test('the list and the deployments read every 30 s, a page that does not change never', () => {
    expect(actPollDelay(at({ kind: 'runs', workflowId: null }))).toBe(ACT_LIST_POLL_MS);
    expect(actPollDelay(at({ kind: 'deployments' }))).toBe(ACT_LIST_POLL_MS);
    expect(actPollDelay(at({ kind: 'pending' }))).toBe(ACT_LIST_POLL_MS);
    expect(actPollDelay(at({ kind: 'caches' }))).toBeNull();
    expect(actPollDelay(at({ kind: 'file', path: 'a.yml', ref: 'main' }))).toBeNull();
  });

  test('a run that is still going is read every 5 s, a finished one is not', () => {
    const data = at({ kind: 'run', runId: 5, attempt: null, tab: 'summary' });
    expect(actPollDelay(data)).toBeNull();
    data.extra.set('run:5@', { data: { run: { status: 'in_progress' }, jobs: [] } });
    expect(actPollDelay(data)).toBe(ACT_RUN_POLL_MS);
    data.extra.set('run:5@', { data: { run: { status: 'completed' }, jobs: [] } });
    expect(actPollDelay(data)).toBeNull();
    data.extra.set('run:5@2', { data: { run: { status: 'queued' }, jobs: [] } });
    data.page = { kind: 'run', runId: 5, attempt: 2, tab: 'summary' };
    expect(actPollDelay(data)).toBe(ACT_RUN_POLL_MS);
  });

  test('a job that is active is read every 5 s even when its run is done', () => {
    const data = at({ kind: 'job', runId: 5, jobId: 8, attempt: null });
    data.extra.set('run:5@', { data: { run: { status: 'completed' }, jobs: [] } });
    expect(actPollDelay(data)).toBeNull();
    data.extra.set('job:8', { data: { job: { status: 'in_progress' } } });
    expect(actPollDelay(data)).toBe(ACT_RUN_POLL_MS);
    data.extra.set('job:8', { data: { job: { status: 'completed' } } });
    expect(actPollDelay(data)).toBeNull();
  });

  test('a window that is not in front reads at most once a minute', () => {
    expect(actPollDelay(at({ kind: 'runs', workflowId: null }), { focused: false })).toBe(ACT_BACKGROUND_POLL_MS);
    const running = at({ kind: 'run', runId: 5, attempt: null, tab: 'summary' });
    running.extra.set('run:5@', { data: { run: { status: 'in_progress' }, jobs: [] } });
    expect(actPollDelay(running, { focused: false })).toBe(ACT_BACKGROUND_POLL_MS);
    expect(actPollDelay(at({ kind: 'caches' }), { focused: false })).toBeNull();
  });
});

describe('the controller: state', () => {
  test('subscribers hear every bump until they leave', () => {
    const ctl = started();
    const heard = vi.fn();
    const leave = ctl.subscribe(heard);
    const before = ctl.getVersion();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ctl.getVersion()).toBe(before + 1);
    leave();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('a dialog is shown with a new key each time, and closing it with none open does not repaint', () => {
    const ctl = started();
    const heard = vi.fn();
    ctl.subscribe(heard);
    ctl.closeDialog();
    expect(heard).not.toHaveBeenCalled();
    ctl.showDialog('one');
    const first = ctl.dialog?.key;
    ctl.showDialog('two');
    expect(ctl.dialog?.key).toBe((first as number) + 1);
    expect(heard).toHaveBeenCalledTimes(2);
    ctl.closeDialog();
    expect(ctl.dialog).toBeNull();
    expect(heard).toHaveBeenCalledTimes(3);
  });

  test('the selected repository is the chosen one, else the first, else none', () => {
    const ctl = started([{ path: REPO }, { path: OTHER }]);
    expect(ctl.selectedRepo()?.path).toBe(REPO);
    ctl.state.selectedRepo = OTHER;
    expect(ctl.selectedRepo()?.path).toBe(OTHER);
    ctl.state.selectedRepo = '/gone';
    expect(ctl.selectedRepo()?.path).toBe(REPO);
    ctl.state.repositories = null;
    expect(ctl.selectedRepo()).toBeNull();
    expect(ctl.current()).toBeNull();
  });

  test('the data of a repository starts with the remote saved for it', () => {
    const ctl = started();
    pageDeps.prSavedRemote = (_id: string, path: string) => (path === REPO ? 'upstream' : null);
    expect(ctl.repoData(REPO).remote).toBe('upstream');
    expect(ctl.repoData(REPO)).toBe(ctl.repoData(REPO));
    expect(ctl.repoData(OTHER).remote).toBeNull();
    expect(ctl.current()?.data.remote).toBe('upstream');
  });
});

