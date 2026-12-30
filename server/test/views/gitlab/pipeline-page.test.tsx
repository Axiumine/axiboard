// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline's page: its facts, its jobs and what may be done with it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PipelineRow } from '@axiboard/shared/remote/dto-gitlab';
import { PipelinePage } from '../../../src/views/gitlab/pipeline-page';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { job, pipeline } from './fixtures';

interface Read {
  readonly stages?: unknown;
  readonly summary?: unknown;
  readonly variables?: unknown;
}

const STAGES = [{ name: 'test', status: 'failed', jobs: [job({ id: 31, status: 'failed', allowFailure: true, duration: 5 }), job({ id: 32, name: 'e2e' })] }];

const read = (row: PipelineRow, { stages = STAGES, summary = null, variables = null }: Read = {}) => ({ ok: true, pipeline: row, stages, summary, variables });

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly jobs: number[];
  readonly sent: () => unknown[];
}

async function show(t: TestContext, answer: unknown): Promise<Shown> {
  const link = createFakeLink({ 'get-gitlab-pipeline': answer, 'edit-gitlab-pipelines': { ok: true } });
  const jobs: number[] = [];
  const screen = await renderInShell(<PipelinePage repo={REF} id={41} focused onJob={(jobId) => jobs.push(jobId)} />, createHosts(link, 'gitlab.pipelines', {}), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  return { screen, link, jobs, sent: () => link.callsOf('edit-gitlab-pipelines').map((params) => params[2]) };
}

const RICH = pipeline({
  status: 'running',
  user: { username: 'ann', name: 'Ann', avatarUrl: null, webUrl: null },
  duration: 70,
  coverage: '81.5',
  yamlErrors: 'jobs:x config is invalid',
  webUrl: 'https://gitlab.example.com/g/p/-/pipelines/41',
});

test('a pipeline shows its facts, the test report, its variables and its jobs', async (t) => {
  const summary = { total: 10, success: 8, failed: 1, skipped: 1, error: 0, time: null };
  const variables = [
    { key: 'ENV', type: 'env_var', value: 'prod' },
    { key: 'TOKEN', type: 'env_var', value: null },
  ];
  const { screen, jobs } = await show(t, read(RICH, { summary, variables }));
  const frame = await screen.frame();
  const parts = [/#41 main/, /Running · main · push · Ann · 1m 10s · coverage 81\.5%/, /2 jobs/, /Tests: 10 total, 1 failed, 0 errors, 1 skipped/, /Variables: ENV=prod, TOKEN=hidden/, /config is invalid/, /test › unit/, /Failed · allowed to fail · 5s/, /test › e2e/];
  for (const part of parts) assert.match(frame, part);
  await screen.press('down', 'return');
  assert.deepEqual(jobs, [32]);
});

test('a running pipeline is cancelled after a yes, and its link copied', async (t) => {
  const { screen, sent, link } = await show(t, read(RICH));
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Cancel pipeline/);
  assert.doesNotMatch(menu, /Delete pipeline/);
  await screen.press('return', 'y');
  assert.deepEqual(sent(), [{ kind: 'cancel-pipeline', pipelineId: 41 }]);
  await screen.press('.', 'down', 'return');
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  const before = link.callsOf('get-gitlab-pipeline').length;
  await screen.press('r');
  assert.equal(link.callsOf('get-gitlab-pipeline').length, before + 1);
});

test('a failed pipeline is retried, or deleted after a yes', async (t) => {
  const { screen, sent } = await show(t, read(pipeline({ status: 'failed', webUrl: 'https://gitlab.example.com/x' })));
  await screen.press('.', 'return', 'y');
  await screen.press('.', 'down', 'return');
  assert.match(await screen.frame(), /are deleted on GitLab/);
  await screen.press('n');
  await screen.press('.', 'down', 'return', 'y');
  assert.deepEqual(sent(), [
    { kind: 'retry-pipeline', pipelineId: 41 },
    { kind: 'delete-pipeline', pipelineId: 41 },
  ]);
});

test('a passed pipeline with no link offers only to delete it, and says when it has no job', async (t) => {
  const { screen } = await show(t, read(pipeline(), { stages: [], variables: [] }));
  const frame = await screen.frame();
  assert.match(frame, /No jobs\./);
  assert.match(frame, /0 jobs/);
  assert.doesNotMatch(frame, /Variables|Tests:|coverage/);
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Delete pipeline/);
  assert.doesNotMatch(menu, /Copy link|Retry|Cancel pipeline/);
});

test('an answer with no pipeline shows nothing and offers no action', async (t) => {
  const { screen } = await show(t, { ok: true });
  await screen.press('.');
  assert.doesNotMatch(await screen.frame(), /Delete pipeline|No jobs/);
});
