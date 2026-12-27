// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline's page: its head and buttons, its stages with their job cards and downstream pipelines, its test summary
// and the variables it ran with.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { BASE, detailOf, flush, job, makeStore, pick, put, renderLive, setUpApi, stage, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { PipelinePage } from './PipelinePage';
import type { PipelinesStore } from './store';
import type { PipelineDetail } from './types';
import { must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(tearDownApi);

async function draw(detail: PipelineDetail) {
  api.getGitlabPipeline.mockResolvedValue({ ok: true, ...detail });
  store.page = { kind: 'pipeline', id: detail.pipeline.id };
  const view = renderLive(store, () => <PipelinePage store={store} id={detail.pipeline.id} />);
  await store.loadPipeline(detail.pipeline.id);
  await flush();
  return view;
}

describe('states', () => {
  test('it says it is reading, and a failed read says why and tries again', async () => {
    const view = renderLive(store, () => <PipelinePage store={store} id={5} />);
    expect(view.container.textContent).toContain('Reading the pipeline…');
    api.getGitlabPipeline.mockResolvedValueOnce({ error: 'Gone.', code: 'not-found' });
    await store.loadPipeline(5);
    await flush();
    expect(view.container.querySelector('.git-empty-title')?.textContent).toBe('Not found on GitLab');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(api.getGitlabPipeline).toHaveBeenCalledTimes(2);
  });
});

describe('head and details', () => {
  test('the head says what the pipeline is, and a quiet failure and YAML errors are said above the graph', async () => {
    const view = await draw(detailOf(2005, {}, { name: 'Nightly', coverage: '79.70', yamlErrors: 'jobs:build config should be a hash' }));
    expect(view.container.querySelector('h2')?.textContent).toBe('Nightly');
    expect(view.container.querySelector('.act-subtle')?.textContent).toContain('Passed');
    expect(view.container.querySelector('.act-subtle')?.textContent).toContain('started by Ann Lee');
    expect(view.container.querySelector('[data-section="yaml-errors"]')?.textContent).toBe('jobs:build config should be a hash');
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('79.70%');
    api.getGitlabPipeline.mockResolvedValueOnce({ error: 'Slow down' });
    await store.loadPipeline(2005, true);
    await flush();
    expect(view.container.querySelector('.act-banner--warn')?.textContent).toBe('Slow down');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('a tag, a pipeline with no wait, a merge request pipeline, one not started, and one with no jobs', async () => {
    const view = await draw(detailOf(2005, { stages: [] }, { tag: true, ref: 'v1.0.0', queuedDuration: null, duration: null, startedAt: null, finishedAt: null, user: null, status: 'created' }));
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('tag v1.0.0');
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('no wait');
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('not started');
    expect(view.container.querySelector('[data-section="graph"]')?.textContent).toBe('This pipeline has no jobs.');
    put(store, store.pipelines, 2005, detailOf(2005, {}, { mrIid: 4, queuedDuration: 7 }));
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('!4');
    expect(view.container.querySelector('[data-section="details"]')?.textContent).toContain('7s');
  });
});

describe('buttons', () => {
  test('a running pipeline can be cancelled, a failed one retried, any one deleted after a confirmation, or opened on GitLab', async () => {
    const view = await draw(detailOf(2005, { stages: [stage('test', [job(2, { status: 'failed' })], 'failed')] }, { status: 'running', iid: null }));
    expect(screen.queryByText('Retry failed jobs')).toBeNull();
    fireEvent.click(screen.getByText('Cancel pipeline'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'cancel-pipeline', pipelineId: 2005 });
    await flush();
    put(store, store.pipelines, 2005, detailOf(2005, { stages: [stage('test', [job(2, { status: 'failed' })], 'failed')] }, { status: 'failed' }));
    expect(screen.queryByText('Cancel pipeline')).toBeNull();
    fireEvent.click(screen.getByText('Retry failed jobs'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'retry-pipeline', pipelineId: 2005 });
    await flush();
    fireEvent.click(pick(view.container, '[data-act="open-web"]'));
    expect(api.openExternal).toHaveBeenCalledWith(`${BASE}/-/pipelines/2005`);
    fireEvent.click(screen.getByText('Delete'));
    expect(store.dialog).toMatchObject({ kind: 'confirm', title: 'Delete pipeline?', danger: true, params: { kind: 'delete-pipeline', pipelineId: 2005 } });
    const after = unchecked<{ after?: () => void }>(store.dialog).after;
    api.getGitlabPipelines.mockClear();
    store.go({ kind: 'job', id: 1 });
    after?.();
    expect(store.page).toEqual({ kind: 'pipeline', id: 2005 });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
  });

  test('a finished pipeline whose failures are allowed has nothing to retry, and the buttons wait while a change runs', async () => {
    const view = await draw(detailOf(2005, { stages: [stage('test', [job(2, { status: 'failed', allowFailure: true })])] }));
    expect(screen.queryByText('Retry failed jobs')).toBeNull();
    act(() => {
      store.busy = true;
      store.bump();
    });
    expect(screen.getByText('Delete')).toBeDisabled();
    expect(must(view.container.querySelector<HTMLButtonElement>('[data-act="retry-job"]')).disabled).toBe(true);
  });
});

describe('the graph', () => {
  const stages = [
    stage('build', [job(1, { name: 'compile', stage: 'build' })]),
    stage(
      'deploy',
      [
        job(3, { name: 'ship', stage: 'deploy', status: 'manual', duration: null, startedAt: null, finishedAt: null }),
        job(4, { name: 'docs', stage: 'deploy', status: 'running', duration: null, finishedAt: null, startedAt: '2026-12-18T20:12:10Z' }),
        job(5, { name: 'trigger-docs', stage: 'deploy', status: 'running', downstream: { id: 900, projectId: 7, status: 'running', ref: 'main', sha: 'b'.repeat(40), webUrl: 'https://gitlab.com/acme/widgets/-/pipelines/900' } }),
        job(6, { name: 'trigger-other', stage: 'deploy', status: 'success', downstream: { id: 901, projectId: 8, status: 'success', ref: 'main', sha: 'c'.repeat(40), webUrl: 'https://gitlab.com/acme/other/-/pipelines/901' } }),
        job(7, { name: 'trigger-same', stage: 'deploy', status: 'success', downstream: { id: 902, projectId: null, status: 'failed', ref: 'main', sha: 'd'.repeat(40), webUrl: null } }),
      ],
      'running',
    ),
  ];

  test('each stage is a column of job cards: a job opens its page, a manual job plays, a finished one runs again', async () => {
    const view = await draw(detailOf(2005, { stages }, { status: 'running' }));
    expect(view.container.querySelectorAll('.act-graph-col')).toHaveLength(2);
    fireEvent.click(pick(view.container, '[data-job="1"] [data-act="open-job"]'));
    expect(store.page).toEqual({ kind: 'job', id: 1 });
    fireEvent.click(pick(view.container, '[data-job="3"] [data-act="play-job"]'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'play-job', jobId: 3 });
    await flush();
    fireEvent.click(pick(view.container, '[data-job="1"] [data-act="retry-job"]'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'retry-job', jobId: 1 });
    expect(view.container.querySelector('[data-job="4"] [data-act]')?.getAttribute('data-act')).toBe('open-job');
    expect(view.container.querySelector('[data-job="4"] [data-act="retry-job"]')).toBeNull();
    expect(view.container.querySelector('[data-job="5"] [data-act="retry-job"]')).toBeNull();
    await flush();
  });

  test('a bridge job names its downstream pipeline: the one in this project opens here, one of another project on GitLab', async () => {
    const view = await draw(detailOf(2005, { stages }, { status: 'running' }));
    const here = pick(view.container, '[data-job="5"]');
    expect(here.textContent).toContain('Downstream pipeline #900: running');
    expect(here.textContent).not.toContain('another project');
    fireEvent.click(pick(here, '[data-act="open-downstream"]'));
    expect(store.page).toEqual({ kind: 'pipeline', id: 900 });
    const other = pick(view.container, '[data-job="6"]');
    expect(other.textContent).toContain('(another project)');
    fireEvent.click(pick(other, '[data-act="open-downstream"]'));
    expect(api.openExternal).toHaveBeenCalledWith('https://gitlab.com/acme/other/-/pipelines/901');
    const unknown = pick(view.container, '[data-job="7"]');
    expect(unknown.textContent).toContain('Downstream pipeline #902: failed');
    expect(unknown.textContent).not.toContain('another project');
  });
});

describe('tests and variables', () => {
  test('the summary of the tests, with and without a time', async () => {
    const view = await draw(detailOf(2005, { summary: { total: 10, success: 7, failed: 2, skipped: 1, error: 0, time: 65 } }));
    expect(view.container.querySelector('[data-section="tests"]')?.textContent).toContain('10 tests in 1m 5s');
    put(store, store.pipelines, 2005, detailOf(2005, { summary: { total: 1, success: 1, failed: 0, skipped: 0, error: 0, time: null } }));
    expect(view.container.querySelector('[data-section="tests"] .act-subtle')?.textContent).toBe('1 test');
  });

  test('the variables are shown by name, their values only when asked, and one the project keeps secret never', async () => {
    const view = await draw(
      detailOf(2005, {
        variables: [
          { key: 'DEPLOY_ENV', type: 'env_var', value: 'staging' },
          { key: 'CERT', type: 'file', value: null },
        ],
      }),
    );
    const rows = (): string[] => [...view.container.querySelectorAll('.act-variables .act-tr')].map((row) => row.textContent);
    expect(rows()).toEqual(['DEPLOY_ENVvariable••••••', 'CERTfile••••••']);
    fireEvent.click(screen.getByText('Show values'));
    expect(rows()).toEqual(['DEPLOY_ENVvariablestaging', 'CERTfilehidden: the project keeps it secret']);
    fireEvent.click(screen.getByText('Hide values'));
    expect(rows()[0]).toContain('••••••');
  });

  test('a pipeline with no variables shows no section', async () => {
    const view = await draw(detailOf(2005, { variables: [] }));
    expect(view.container.querySelector('[data-section="variables"]')).toBeNull();
  });
});
