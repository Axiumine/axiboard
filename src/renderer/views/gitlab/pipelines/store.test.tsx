// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// store.ts: what the view keeps for a project folder: where it is, what main answered for each page, the filters,
// the changes and their notice, and what is read again while something goes.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, detailOf, jobDetail, listOf, makeStore, pipeline, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { wantedPipelines } from './wanted-pipeline';
import { AFTER_CHANGE_MS, JOB_EVERY_MS, LIST_EVERY_MS, LOG_EVERY_MS, PIPELINE_EVERY_MS, PipelinesStore, resetStores, storeFor } from './store';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(() => {
  vi.useRealTimers();
  tearDownApi();
});

const settle = async (): Promise<void> => {
  await vi.waitFor(() => {
    /* let the reads end */
  });
  await new Promise((r) => setTimeout(r, 0));
};

describe('calls to main', () => {
  test('a call names the project, the folder and the remote, and keeps what the caller sends', async () => {
    await store.ask('getGitlabPipeline', { pipelineId: 5 });
    expect(api.getGitlabPipeline).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', pipelineId: 5 });
  });

  test('a call that throws, and one that answers nothing, are failures', async () => {
    api.getGitlabPipeline.mockRejectedValueOnce(new Error('boom'));
    expect(await store.ask('getGitlabPipeline')).toEqual({ error: 'boom', code: 'glab-failed' });
    api.getGitlabPipeline.mockRejectedValueOnce('plain text');
    expect(await store.ask('getGitlabPipeline')).toEqual({ error: 'plain text', code: 'glab-failed' });
    api.getGitlabPipeline.mockResolvedValueOnce(null);
    expect(await store.ask('getGitlabPipeline')).toEqual({ error: 'Main gave no answer.', code: 'glab-failed' });
  });

  test('listeners hear every change and stop when they unsubscribe', () => {
    const heard = vi.fn();
    const off = store.subscribe(heard);
    store.bump();
    off();
    store.bump();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(store.getVersion()).toBe(2);
  });
});

describe('reads', () => {
  test('a read shows loading, then what came; a failure keeps its words and drops the data, a quiet one keeps the data', async () => {
    const reading = store.loadPipeline(5);
    const entry = store.slot(store.pipelines, 5);
    expect([entry.loading, entry.error]).toEqual([true, null]);
    await reading;
    expect([entry.loading, entry.data?.pipeline.id, entry.error]).toEqual([false, 5, null]);
    api.getGitlabPipeline.mockResolvedValueOnce({ error: 'gone', code: 'not-found' });
    await store.loadPipeline(5, true);
    expect([entry.error, entry.code, entry.data?.pipeline.id]).toEqual(['gone', 'not-found', 5]);
    api.getGitlabPipeline.mockResolvedValueOnce({ error: 'gone again' });
    await store.loadPipeline(5);
    expect([entry.error, entry.code, entry.data]).toEqual(['gone again', null, null]);
    api.getGitlabPipeline.mockResolvedValueOnce({ cancelled: true });
    await store.loadPipeline(5);
    expect(entry.error).toBe('Not answered');
  });

  test('an answer that comes after a newer read is dropped', async () => {
    let first: (value: unknown) => void = () => {};
    api.getGitlabPipelines.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          first = resolve;
        }),
    );
    const slow = store.loadList();
    await store.loadList();
    expect(store.list.data?.items).toEqual([]);
    first({ ok: true, ...listOf([pipeline(1)]) });
    await slow;
    expect(store.list.data?.items).toEqual([]);
  });

  test('the list reads the page and the filters', async () => {
    store.filters = { status: 'failed', ref: 'dev', source: 'push', username: 'ann' };
    store.listPage = 2;
    await store.loadList();
    expect(api.getGitlabPipelines).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', page: 2, status: 'failed', ref: 'dev', source: 'push', username: 'ann' });
  });

  test('a job read once it ended reads its log again, one that goes on does not', async () => {
    api.getGitlabJob.mockResolvedValueOnce({ ok: true, ...jobDetail(8, { status: 'running' }) });
    await store.loadJob(8);
    expect(api.getGitlabJobLog).not.toHaveBeenCalled();
    api.getGitlabJob.mockResolvedValueOnce({ ok: true, ...jobDetail(8, { status: 'running' }) });
    await store.loadJob(8, true);
    expect(api.getGitlabJobLog).not.toHaveBeenCalled();
    await store.loadJob(8, true);
    expect(api.getGitlabJobLog).toHaveBeenCalledTimes(1);
    await store.loadJob(8, true);
    expect(api.getGitlabJobLog).toHaveBeenCalledTimes(1);
  });

  test('the CI file with and without a ref, the Manage lists with their filters, the run form with and without a ref', async () => {
    await store.loadCi();
    expect(api.getGitlabCiFile).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin' });
    await store.loadCi('dev');
    expect(api.getGitlabCiFile).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', ref: 'dev' });
    expect(store.manageKey('environments')).toBe('environments|1|available|');
    await store.loadManage('environments');
    expect(api.getGitlabPipelinesManage).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', section: 'environments', page: 1, state: 'available', environment: '' });
    await store.runForm('fe');
    expect(api.getGitlabRunForm).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', query: 'fe' });
    await store.runForm('', 'dev');
    expect(api.getGitlabRunForm).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', query: '', ref: 'dev' });
  });
});

describe('where the view is', () => {
  test('the first page is read when the view opens, once', async () => {
    store.open();
    store.open();
    await settle();
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    store.open();
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
  });

  test('the pipeline asked for from elsewhere is opened in place of the page the user left, which Back goes to; who asked hears when GitLab has it no more', async () => {
    const onGone = vi.fn();
    const want = (): void => {
      wantedPipelines.want('p1', PATH, { id: 5, onGone });
    };
    store.go({ kind: 'ci' });
    want();
    store.open();
    await settle();
    expect(store.page).toEqual({ kind: 'pipeline', id: 5 });
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(1);
    expect(api.getGitlabPipelines).not.toHaveBeenCalled();
    expect(onGone).not.toHaveBeenCalled();
    // Asked for where it is already: it is read again, and Back still goes to the page before it.
    api.getGitlabPipeline.mockResolvedValue({ error: 'Not found', code: 'not-found' });
    want();
    store.open();
    await settle();
    expect(onGone).toHaveBeenCalledTimes(1);
    store.back();
    expect(store.page).toEqual({ kind: 'ci' });
    // From the page of another one.
    store.go({ kind: 'pipeline', id: 6 });
    want();
    store.open();
    store.back();
    expect(store.page).toEqual({ kind: 'pipeline', id: 6 });
    await settle();
  });

  test('each page reads what it shows', async () => {
    store.go({ kind: 'pipeline', id: 5 });
    store.go({ kind: 'job', id: 8 });
    store.go({ kind: 'ci' });
    store.go({ kind: 'manage', section: 'runners' });
    store.go({ kind: 'list' });
    await settle();
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(1);
    expect([api.getGitlabJob, api.getGitlabJobLog, api.getGitlabCiFile, api.getGitlabPipelinesManage, api.getGitlabPipelines].map((m) => m.mock.calls.length)).toEqual([1, 1, 1, 1, 1]);
  });

  test('back goes to the page left, to the list when there is none, and reads what is not the list quietly', async () => {
    store.go({ kind: 'pipeline', id: 5 });
    store.go({ kind: 'job', id: 8 });
    await settle();
    store.back();
    expect(store.page).toEqual({ kind: 'pipeline', id: 5 });
    store.back();
    expect(store.page).toEqual({ kind: 'list' });
    store.back();
    expect(store.page).toEqual({ kind: 'list' });
    store.go({ kind: 'ci' });
    store.goHome();
    expect(store.page).toEqual({ kind: 'list' });
    store.back();
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('filters and pages read the list from its first page, and a page below 1 is the first', async () => {
    store.setListPage(3);
    expect(store.listPage).toBe(3);
    store.setFilters({ status: 'failed' });
    expect([store.listPage, store.filters.status]).toEqual([1, 'failed']);
    store.setListPage(-4);
    expect(store.listPage).toBe(1);
    store.setManage('environments', { state: 'stopped' });
    store.setManage('deployments', { page: 3 });
    expect(store.manageFilters.environments).toEqual({ page: 1, state: 'stopped', environment: '' });
    expect(store.manageFilters.deployments.page).toBe(3);
    await settle();
  });
});

describe('changes', () => {
  test('a change reads the page again, now and later, and its words are the notice', async () => {
    vi.useFakeTimers();
    store.go({ kind: 'pipeline', id: 5 });
    await vi.advanceTimersByTimeAsync(0);
    const answer = await store.edit({ kind: 'retry-pipeline', pipelineId: 5 });
    expect(answer.ok).toBe(true);
    expect(store.notice).toEqual({ text: 'Done.', error: false });
    expect(store.busy).toBe(false);
    const before = api.getGitlabPipeline.mock.calls.length;
    for (const ms of AFTER_CHANGE_MS) await vi.advanceTimersByTimeAsync(ms);
    expect(api.getGitlabPipeline.mock.calls).toHaveLength(before + AFTER_CHANGE_MS.length);
  });

  test('a change that fails shows its error and reads nothing; dispose stops what waits', async () => {
    vi.useFakeTimers();
    api.editGitlabPipelines.mockResolvedValueOnce({ error: 'GitLab said no', code: 'forbidden' });
    expect((await store.edit({ kind: 'cancel-job', jobId: 1 })).ok).toBeUndefined();
    expect(store.notice).toEqual({ text: 'GitLab said no', error: true });
    api.editGitlabPipelines.mockResolvedValueOnce({ cancelled: true });
    await store.edit({ kind: 'cancel-job', jobId: 1 });
    expect(store.notice).toEqual({ text: 'Not answered', error: true });
    await store.edit({ kind: 'cancel-job', jobId: 1 });
    const calls = api.getGitlabPipelines.mock.calls.length;
    store.dispose();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.getGitlabPipelines.mock.calls).toHaveLength(calls);
  });

  test('a download tells how it went, and says nothing when the user cancelled', async () => {
    api.saveGitlabJobLog.mockResolvedValueOnce({ ok: true, message: "Saved the job's log.", path: '/x' });
    await store.download('saveGitlabJobLog', 8, 'job-8');
    expect(api.saveGitlabJobLog).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', jobId: 8, suggestedName: 'job-8' });
    expect(store.notice).toEqual({ text: "Saved the job's log.", error: false });
    api.saveGitlabJobArtifacts.mockResolvedValueOnce({ cancelled: true });
    store.setNotice(null);
    await store.download('saveGitlabJobArtifacts', 8, 'a');
    expect(store.notice).toBeNull();
    api.saveGitlabJobArtifacts.mockResolvedValueOnce({ error: 'expired', code: 'not-found' });
    await store.download('saveGitlabJobArtifacts', 8, 'a');
    expect(store.notice).toEqual({ text: 'expired', error: true });
  });

  test('a dialog opens and closes', () => {
    store.openDialog({ kind: 'run' });
    expect(store.dialog).toEqual({ kind: 'run' });
    store.openDialog(null);
    expect(store.dialog).toBeNull();
  });
});

describe('reading again while something goes', () => {
  const t0 = 1_000_000;

  test('the list every 30 seconds, and not while it is being read', async () => {
    await store.loadList();
    store.list.at = t0;
    api.getGitlabPipelines.mockClear();
    store.poll(t0 + LIST_EVERY_MS - 1);
    expect(api.getGitlabPipelines).not.toHaveBeenCalled();
    store.poll(t0 + LIST_EVERY_MS);
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    store.list.at = t0;
    store.list.loading = true;
    store.poll(t0 + LIST_EVERY_MS);
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    await settle();
  });

  test('a pipeline while it goes, not once it is over', async () => {
    api.getGitlabPipeline.mockResolvedValue({ ok: true, ...detailOf(5, {}, { status: 'running' }) });
    store.go({ kind: 'pipeline', id: 5 });
    await settle();
    const entry = store.slot(store.pipelines, 5);
    entry.at = t0;
    api.getGitlabPipeline.mockClear();
    store.poll(t0 + PIPELINE_EVERY_MS - 1);
    expect(api.getGitlabPipeline).not.toHaveBeenCalled();
    store.poll(t0 + PIPELINE_EVERY_MS);
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(1);
    await settle();
    entry.at = t0;
    entry.data = detailOf(5);
    store.poll(t0 + PIPELINE_EVERY_MS);
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(1);
    entry.data = null;
    store.poll(t0 + PIPELINE_EVERY_MS);
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(1);
  });

  test('a job and its log while the job goes, each at its own pace', async () => {
    store.page = { kind: 'job', id: 99 };
    store.poll(t0);
    expect(api.getGitlabJob).not.toHaveBeenCalled();
    api.getGitlabJob.mockResolvedValue({ ok: true, ...jobDetail(8, { status: 'running' }) });
    store.go({ kind: 'job', id: 8 });
    await settle();
    const job = store.slot(store.jobs, 8);
    const log = store.slot(store.logs, 8);
    job.at = t0;
    log.at = t0;
    api.getGitlabJob.mockClear();
    api.getGitlabJobLog.mockClear();
    store.poll(t0 + LOG_EVERY_MS);
    expect([api.getGitlabJob.mock.calls.length, api.getGitlabJobLog.mock.calls.length]).toEqual([0, 1]);
    job.at = t0;
    log.at = t0;
    store.poll(t0 + JOB_EVERY_MS);
    expect([api.getGitlabJob.mock.calls.length, api.getGitlabJobLog.mock.calls.length]).toEqual([1, 2]);
    await settle();
    job.loading = true;
    log.loading = true;
    job.at = t0;
    log.at = t0;
    store.poll(t0 + JOB_EVERY_MS);
    expect([api.getGitlabJob.mock.calls.length, api.getGitlabJobLog.mock.calls.length]).toEqual([1, 2]);
    job.loading = false;
    job.data = jobDetail(8);
    store.poll(t0 + JOB_EVERY_MS * 3);
    expect(api.getGitlabJob.mock.calls).toHaveLength(1);
  });

  test('a page that is not read again by itself is left alone', () => {
    store.go({ kind: 'ci' });
    api.getGitlabCiFile.mockClear();
    store.poll(Date.now() + 10 * LIST_EVERY_MS);
    store.poll();
    expect(api.getGitlabCiFile).not.toHaveBeenCalled();
  });
});

describe('the stores of the project folders', () => {
  test('a folder on a remote has one store, and resetting forgets them', () => {
    const same = storeFor('p1', PATH, 'origin');
    expect(same).toBe(store);
    expect(storeFor('p1', PATH, 'upstream')).not.toBe(store);
    expect(storeFor('p2', PATH, 'origin')).not.toBe(store);
    resetStores();
    expect(storeFor('p1', PATH, 'origin')).not.toBe(store);
  });
});
