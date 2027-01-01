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
import { choose, job, pipeline } from './fixtures';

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
  /** The pipelines the page asked to show over it. */
  readonly pipelines: number[];
  /** How often the page said its pipeline is gone. */
  readonly gone: () => number;
  readonly sent: () => unknown[];
}

async function show(t: TestContext, answer: unknown, edit: unknown = { ok: true }): Promise<Shown> {
  const link = createFakeLink({ 'get-gitlab-pipeline': answer, 'edit-gitlab-pipelines': edit });
  const jobs: number[] = [];
  const pipelines: number[] = [];
  let left = 0;
  const onGone = (): void => {
    left += 1;
  };
  const screen = await renderInShell(<PipelinePage repo={REF} id={41} focused onJob={(jobId) => jobs.push(jobId)} onPipeline={(id) => pipelines.push(id)} onGone={onGone} />, createHosts(link, 'gitlab.pipelines', {}), { width: 160, height: 40 });
  t.after(() => screen.destroy());
  return { screen, link, jobs, pipelines, gone: () => left, sent: () => link.callsOf('edit-gitlab-pipelines').map((params) => params[2]) };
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
  const parts = [/#41 main/, /Running · main · abc12300 · Push · Ann · 1m 10s · coverage 81\.5%/, /2 jobs/, /Tests: 10 total, 1 failed, 0 errors, 1 skipped/, /Variables 2/, /config is invalid/, /test › unit/, /Failed · allowed to fail · 5s/, /test › e2e/];
  for (const part of parts) assert.match(frame, part);
  await screen.press('down', 'return');
  assert.deepEqual(jobs, [32]);
  await screen.press('right');
  const masked = await screen.frame();
  assert.match(masked, /variable · ••••••/);
  assert.doesNotMatch(masked, /prod|keeps it secret/);
  // A hidden value is not read.
  await screen.press('return');
  assert.match(await screen.frame(), /variable · ••••••/);
  await screen.press('v');
  const shown = await screen.frame();
  assert.match(shown, /variable · prod/);
  assert.match(shown, /variable · hidden: the project keeps it secret/);
  // Enter reads a value whole; the secret one has none to read.
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /variable · prod/);
  await screen.press('up', 'return');
  const whole = await screen.frame();
  assert.match(whole, /prod/);
  assert.doesNotMatch(whole, /variable ·/);
  await screen.press('escape');
  assert.match(await screen.frame(), /variable · prod/);
  await screen.press('v');
  assert.doesNotMatch(await screen.frame(), /prod/);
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
  const { screen, sent, gone } = await show(t, read(pipeline({ status: 'failed', webUrl: 'https://gitlab.example.com/x' })));
  await screen.press('.', 'return', 'y');
  await screen.press('.', 'down', 'return');
  assert.match(await screen.frame(), /permanently delete pipeline #41/);
  await screen.press('n');
  assert.equal(gone(), 0);
  await screen.press('.', 'down', 'return', 'y');
  assert.equal(gone(), 1);
  assert.deepEqual(sent(), [
    { kind: 'retry-pipeline', pipelineId: 41 },
    { kind: 'delete-pipeline', pipelineId: 41 },
  ]);
});

test('a pipeline GitLab did not delete stays on screen', async (t) => {
  const { screen, sent, gone } = await show(t, read(pipeline()), { ok: false, error: 'not allowed' });
  await screen.press('.', 'return', 'y');
  assert.equal(sent().length, 1);
  assert.equal(gone(), 0);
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

const down = (projectId: number | null, webUrl: string | null) => ({ id: 90, projectId, status: 'success', ref: 'main', sha: 'abc', webUrl });

test('a job that started a pipeline says so, and opens it, here or by its address', async (t) => {
  const jobs = [job({ id: 1, name: 'same', downstream: down(null, null) }), job({ id: 2, name: 'away', downstream: down(9, 'https://gitlab.example.com/o/p/-/pipelines/90') }), job({ id: 3, name: 'lost', downstream: down(9, null) })];
  const variables = [{ key: 'CERT', type: 'file', value: 'x' }];
  const shown = await show(t, read(pipeline({ projectId: 5 }), { stages: [{ name: 'deploy', status: 'success', jobs }], variables }));
  const frame = await shown.screen.frame();
  assert.match(frame, /Downstream pipeline #90: passed/);
  assert.match(frame, /Downstream pipeline #90: passed \(another project\)/);
  await shown.screen.press('return', 'down', 'return');
  assert.deepEqual(shown.pipelines, [90]);
  assert.match(await shown.screen.frame(), /Sent to the clipboard|cannot copy/);
  await shown.screen.press('down', 'return');
  assert.match(await shown.screen.frame(), /GitLab gave no address for that pipeline\./);
  assert.deepEqual(shown.jobs, []);
  await shown.screen.press('right');
  assert.match(await shown.screen.frame(), /file · ••••••/);
});

test("a merge request's pipeline opens it here, or copies its address", async (t) => {
  const copied: string[] = [];
  const row = pipeline({ mrIid: 7, webUrl: 'https://gitlab.example.com/g/p/-/pipelines/41' });
  const { screen } = await show(t, read(row));
  t.mock.method(screen.setup.renderer, 'copyToClipboardOSC52', (text: string) => copied.push(text) > 0);
  await screen.press('.');
  await choose(screen, 2);
  assert.deepEqual(copied, ['https://gitlab.example.com/g/p/-/merge_requests/7']);
  await screen.press('.');
  await choose(screen, 1);
  assert.deepEqual(screen.place(), { viewId: 'gitlab.mrs', target: { projectId: REF.projectId, folder: REF.folder, focusOn: { iid: '7' } } });
});

test('a merge request pipeline with no address offers only to open it', async (t) => {
  const { screen } = await show(t, read(pipeline({ mrIid: 7 })));
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Merge request !7/);
  assert.doesNotMatch(menu, /Copy/);
});
