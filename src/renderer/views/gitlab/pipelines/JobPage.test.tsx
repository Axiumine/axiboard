// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page: its head and facts, why it failed, the buttons its state allows, its artifacts and its log.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  BASE, flush, jobDetail, makeStore, pick, put, renderLive, setUpApi, tearDownApi,
} from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { JobPage } from './JobPage';
import type { PipelinesStore } from './store';
import type { Job } from './types';

let api: Api;
let store: PipelinesStore;
beforeEach(() => { api = setUpApi(); store = makeStore(); });
afterEach(tearDownApi);

async function draw(job: Partial<Job> = {}, detail: Record<string, unknown> = {}, log: unknown = { ok: true, text: 'one\ntwo\nthree\n', truncated: false }) {
  api.getGitlabJob.mockResolvedValue({ ok: true, ...jobDetail(8, job), ...detail });
  api.getGitlabJobLog.mockResolvedValue(log);
  store.page = { kind: 'job', id: 8 };
  const view = renderLive(store, () => <JobPage store={store} id={8} />);
  await store.loadJob(8);
  await store.loadLog(8);
  await flush();
  return view;
}

describe('states', () => {
  test('it says it is reading, a failed read says why, and Back and Try again work', async () => {
    const view = renderLive(store, () => <JobPage store={store} id={8} />);
    expect(view.container.textContent).toContain('Reading the job…');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
    api.getGitlabJob.mockResolvedValueOnce({ error: 'Gone', code: 'not-found' });
    await store.loadJob(8);
    await flush();
    expect(view.container.querySelector('.git-empty-title')?.textContent).toBe('Not found on GitLab');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(api.getGitlabJob).toHaveBeenCalledTimes(2);
  });
});

describe('head', () => {
  test('a finished job says its state, stage, time and wait, its runner with tags, its commit, and why it failed', async () => {
    const view = await draw(
      { status: 'failed', failureReason: 'script_failure', runner: { id: 5, description: 'saas-linux', shared: true, online: true }, tags: ['docker', 'saas'] },
      { commit: { shortId: 'aaaaaaa', title: 'Fix the cart', author: 'Ann Lee', webUrl: null } },
    );
    expect(view.container.querySelector('h2')?.textContent).toBe('job-8');
    const sub = view.container.querySelector('.act-page-title .act-subtle')?.textContent ?? '';
    expect(sub).toContain('Failed');
    expect(sub).toContain('test');
    expect(sub).toContain('in 48s');
    expect(sub).toContain('queued 1s');
    const facts = view.container.textContent;
    expect(facts).toContain('Runner: saas-linux (shared)');
    expect(view.container.querySelectorAll('.act-runner .act-label')).toHaveLength(2);
    expect(facts).toContain('Commit aaaaaaa: Fix the cart by Ann Lee');
    expect(view.container.querySelector('[data-section="failure"]')?.textContent).toBe('The job script failed.');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('a running job says for how long; a commit with no author, a private runner and an unknown failure reason are said plainly', async () => {
    const view = await draw(
      { status: 'running', duration: null, finishedAt: null, queuedDuration: null, runner: { id: null, description: 'mine', shared: false, online: true } },
      { commit: { shortId: 'bbbbbbb', title: 'Docs', author: '', webUrl: null } },
    );
    expect(view.container.querySelector('.act-page-title .act-subtle')?.textContent).toMatch(/Running · test · for /);
    expect(view.container.textContent).toContain('Runner: mine');
    expect(view.container.textContent).not.toContain('(shared)');
    expect(view.container.textContent).toContain('Commit bbbbbbb: Docs');
    expect(view.container.textContent).not.toContain('Docs by');
    put(store, store.jobs, 8, jobDetail(8, { status: 'failed', failureReason: 'something_odd' }));
    expect(view.container.querySelector('[data-section="failure"]')?.textContent).toBe('The job failed: something odd.');
    put(store, store.jobs, 8, jobDetail(8, { status: 'success', failureReason: 'script_failure' }));
    expect(view.container.querySelector('[data-section="failure"]')).toBeNull();
  });

  test('a job not started shows no time', async () => {
    const view = await draw({ status: 'pending', duration: null, startedAt: null, finishedAt: null, createdAt: null });
    expect(view.container.querySelector('.act-page-title .act-subtle')?.textContent).toBe('Pending · test · queued 1s');
  });
});

describe('buttons', () => {
  const edit = (kind: string) => expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind, jobId: 8 });

  test('a running job can be cancelled', async () => {
    await draw({ status: 'running' });
    fireEvent.click(screen.getByText('Cancel job'));
    edit('cancel-job');
    expect(screen.queryByText('Retry')).toBeNull();
    await flush();
  });

  test('a manual job can be run', async () => {
    await draw({ status: 'manual' });
    fireEvent.click(screen.getByText('Run job'));
    edit('play-job');
    await flush();
  });

  test('a finished job can be retried, or erased after a confirmation unless it is already', async () => {
    const view = await draw({ status: 'success' });
    api.editGitlabPipelines.mockResolvedValueOnce({ ok: true, kind: 'retry-job', message: 'Running the job again.', jobId: 9 });
    fireEvent.click(screen.getByText('Retry'));
    edit('retry-job');
    await flush();
    expect(store.page).toEqual({ kind: 'job', id: 9 });
    store.page = { kind: 'job', id: 8 };
    api.editGitlabPipelines.mockResolvedValueOnce({ ok: true, kind: 'retry-job', message: 'Running the job again.', jobId: 8 });
    fireEvent.click(screen.getByText('Retry'));
    await flush();
    expect(store.page).toEqual({ kind: 'job', id: 8 });
    fireEvent.click(screen.getByText('Erase'));
    expect(store.dialog).toMatchObject({ kind: 'confirm', title: 'Erase job?', danger: true, params: { kind: 'erase-job', jobId: 8 } });
    fireEvent.click(pick(view.container, '[data-act="open-web"]'));
    expect(api.openExternal).toHaveBeenCalledWith(`${BASE}/-/jobs/8`);
    put(store, store.jobs, 8, jobDetail(8, { status: 'success', erasedAt: '2026-12-18T21:00:00Z' }));
    expect(screen.queryByText('Erase')).toBeNull();
  });

  test('the buttons wait while a change runs', async () => {
    await draw({ status: 'success' });
    act(() => { store.busy = true; store.bump(); });
    expect(screen.getByText('Retry').closest('button')).toBeDisabled();
    expect(screen.getByText('Erase')).toBeDisabled();
  });
});

describe('artifacts', () => {
  const artifacts = [{ fileType: 'archive', filename: 'artifacts.zip', size: 292064 }, { fileType: 'metadata', filename: 'metadata.gz', size: null }];

  test('a job with none shows no section', async () => {
    const view = await draw();
    expect(view.container.querySelector('[data-section="artifacts"]')).toBeNull();
  });

  test('its files, when they expire, the zip to download and the deletion after a confirmation', async () => {
    const view = await draw({ artifacts, hasArchive: true, artifactsExpireAt: '2099-01-01T00:00:00Z' });
    const section = pick(view.container, '[data-section="artifacts"]');
    expect(section.textContent).toContain('artifacts.zip');
    expect(section.textContent).toContain('285 KB');
    expect(section.querySelector('.act-section-head .act-subtle')?.textContent).toMatch(/^Expire /);
    fireEvent.click(screen.getByText('Download'));
    expect(api.saveGitlabJobArtifacts).toHaveBeenCalledWith('p1', '/code/widgets', { remote: 'origin', jobId: 8, suggestedName: 'job-8-artifacts' });
    fireEvent.click(screen.getByText('Delete'));
    expect(store.dialog).toMatchObject({ kind: 'confirm', title: 'Delete artifacts?', params: { kind: 'delete-artifacts', jobId: 8 } });
    await flush();
  });

  test('files without an archive have no download, and no expiry says nothing of it', async () => {
    const view = await draw({ artifacts, hasArchive: false });
    expect(screen.queryByText('Download')).toBeNull();
    expect(view.container.querySelector('[data-section="artifacts"] .act-section-head .act-subtle')).toBeNull();
  });

  test('an archive with no file listed still shows its section', async () => {
    const view = await draw({ artifacts: [], hasArchive: true });
    expect(view.container.querySelector('[data-section="artifacts"]')).not.toBeNull();
  });
});

describe('the log', () => {
  test('it shows the log, searches it, follows the end of a running job, and downloads it', async () => {
    const view = await draw({ status: 'running' });
    expect(view.container.querySelectorAll('.act-log-line')).toHaveLength(3);
    const search = screen.getByLabelText('Search the log');
    fireEvent.change(search, { target: { value: 'T' } });
    expect(document.getElementById('gitlab-log-hits')?.textContent).toBe('2 lines');
    fireEvent.change(search, { target: { value: 'one' } });
    expect(document.getElementById('gitlab-log-hits')?.textContent).toBe('1 line');
    fireEvent.change(search, { target: { value: '' } });
    expect(document.getElementById('gitlab-log-hits')?.textContent).toBe('');
    const follow = screen.getByText('Follow the end');
    expect(follow.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(follow);
    expect(follow.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByText('Download log'));
    expect(api.saveGitlabJobLog).toHaveBeenCalledWith('p1', '/code/widgets', { remote: 'origin', jobId: 8, suggestedName: 'job-8' });
    await flush();
  });

  test('scrolling away from the end of a running job stops following', async () => {
    const view = await draw({ status: 'running' });
    const box = pick(view.container, '.act-log');
    Object.defineProperties(box, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 300 } });
    box.scrollTop = 0;
    fireEvent.scroll(box);
    expect(screen.getByText('Follow the end').getAttribute('aria-pressed')).toBe('false');
  });

  test('a section of the log opens and closes', async () => {
    const view = await draw({}, {}, { ok: true, text: 'section_start:1:setup[collapsed=true]\rSetup\ninside\nsection_end:2:setup\r\n', truncated: true });
    expect(view.container.querySelectorAll('.act-log-line')).toHaveLength(1);
    expect(view.container.querySelector('.act-log-note')?.textContent).toContain('Only the end');
    fireEvent.click(pick(view.container, '[data-act="log-section"]'));
    expect(view.container.querySelectorAll('.act-log-line')).toHaveLength(2);
    fireEvent.click(pick(view.container, '[data-act="log-section"]'));
    expect(view.container.querySelectorAll('.act-log-line')).toHaveLength(1);
  });

  test('a log that cannot be read says why and tries again; one being read says so', async () => {
    api.getGitlabJob.mockResolvedValue({ ok: true, ...jobDetail(8) });
    api.getGitlabJobLog.mockResolvedValueOnce({ error: 'GitLab has no log for this job.', code: 'not-found' });
    store.page = { kind: 'job', id: 8 };
    const view = renderLive(store, () => <JobPage store={store} id={8} />);
    await store.loadJob(8);
    expect(view.container.textContent).toContain('Reading the log…');
    await store.loadLog(8);
    await flush();
    expect(view.container.textContent).toContain('GitLab has no log for this job.');
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(api.getGitlabJobLog).toHaveBeenCalledTimes(2);
    expect(view.container.querySelectorAll('.act-log-line').length).toBeGreaterThan(0);
  });
});
