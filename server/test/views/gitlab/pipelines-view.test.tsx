// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pipelines view: the list, a pipeline and its job, "Run pipeline", the Manage pages and the CI file.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/gitlab/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { renderView, type Rendered, type RenderOptions } from '../../support/render-view';
import { choose, field, job, pipeline } from './fixtures';

const view = VIEWS.find((one) => one.id === 'gitlab.pipelines');

const list = (items: readonly unknown[], nextPage: number | null = null) => ({ ok: true, items, page: 1, nextPage });

const FIRST = pipeline({ id: 41, status: 'running', user: { username: 'ann', name: 'Ann', avatarUrl: null, webUrl: null } });
const SECOND = pipeline({ id: 40, status: 'failed', ref: 'dev' });

function linkFor(pipelines: unknown = list([FIRST])): FakeLink {
  return createFakeLink({
    'get-project-forges': forgesAnswer([{ path: '/work/repo', gitlab: true }]),
    'get-gitlab-pipelines': pipelines,
    'get-gitlab-pipeline': { ok: true, pipeline: FIRST, stages: [{ name: 'test', status: 'success', jobs: [job()] }], summary: null, variables: null },
    'get-gitlab-job': { ok: true, job: job({ name: 'lint' }), commit: null, pipeline: null },
    'get-gitlab-job-log': { ok: true, text: 'all good', truncated: false },
    'get-gitlab-run-form': { ok: true, defaultBranch: 'main', branches: ['main'], tags: [], ref: 'main', variables: [] },
    'get-gitlab-pipelines-manage': { ok: true, section: 'schedules', items: [], page: 1, nextPage: null },
    'get-gitlab-ci-file': { ok: true, path: '.gitlab-ci.yml', ref: 'main', defaultBranch: 'main', text: 'stages: []', note: null, lint: null, lintError: null },
    'edit-gitlab-pipelines': { ok: true },
  });
}

async function show(t: TestContext, link: FakeLink, target: ViewTarget = { projectId: 'p1' }, options: RenderOptions = {}): Promise<Rendered> {
  assert.ok(view);
  const screen = await renderView(view, target, link, { width: 140, height: 40, ...options });
  t.after(() => screen.destroy());
  return screen;
}

test('the list shows each pipeline and opens it, down to a job', async (t) => {
  const link = linkFor(list([FIRST, SECOND]));
  const screen = await show(t, link);
  const frame = await screen.frame();
  assert.match(frame, /Pipelines/);
  assert.match(frame, /#41 main/);
  assert.match(frame, /Running · main · push · Ann/);
  assert.match(frame, /Failed · dev · push/);
  await screen.press('return');
  assert.match(await screen.frame(), /test › unit/);
  await screen.press('return');
  assert.match(await screen.frame(), /test › lint/);
  await screen.press('escape', 'escape');
  assert.match(await screen.frame(), /#40 dev/);
});

test('m reads the next page, and r reads again', async (t) => {
  let next: number | null = 2;
  const link = linkFor((_project: unknown, _folder: unknown, params: unknown) => (field(params, 'page') === 1 ? list([FIRST], next) : list([SECOND])));
  const screen = await show(t, link);
  await screen.press('m');
  assert.match(await screen.frame(), /#40 dev/);
  assert.deepEqual(link.callsOf('get-gitlab-pipelines').at(-1)?.[2], { page: 2 });
  next = null;
  await screen.press('r');
  assert.doesNotMatch(await screen.frame(), /#40 dev/);
});

test('shift+m opens the Manage pages and the CI file', async (t) => {
  const link = linkFor();
  const screen = await show(t, link);
  for (const [at, section] of ['schedules', 'environments', 'deployments', 'runners'].entries()) {
    await screen.press('shift+m');
    await choose(screen, at);
    assert.equal(field(link.callsOf('get-gitlab-pipelines-manage').at(-1)?.[2], 'section'), section);
    await screen.press('escape');
  }
  await screen.press('shift+m');
  await choose(screen, 4);
  assert.match(await screen.frame(), /\.gitlab-ci\.yml · main/);
  await screen.press('escape');
  assert.match(await screen.frame(), /#41 main/);
});

test('n runs a pipeline, and goes back to the list when it is started', async (t) => {
  const link = linkFor();
  const screen = await show(t, link);
  await screen.press('n');
  assert.match(await screen.frame(), /Run for: main/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('edit-gitlab-pipelines')[0]?.[2], { kind: 'run', ref: 'main', variables: [] });
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Run for/);
  assert.match(frame, /#41 main/);
});

test('a pipeline asked for is opened first, over the list', async (t) => {
  const link = linkFor();
  const screen = await show(t, link, { projectId: 'p1', focusOn: { pipeline: '41' } });
  assert.match(await screen.frame(), /test › unit/);
  assert.equal(link.callsOf('get-gitlab-pipeline').length, 1);
  await screen.press('escape');
  assert.match(await screen.frame(), /Running · main/);
});

test('a view without the keyboard only shows the list, and an answer with no items is empty', async (t) => {
  const link = linkFor({ ok: true });
  const screen = await show(t, link, { projectId: 'p1' }, { focused: false });
  assert.match(await screen.frame(), /No pipelines\./);
  await screen.press('n');
  assert.equal(link.callsOf('get-gitlab-run-form').length, 0);
});

test('a pipeline that was started is opened, and the list has it when gone back to', async (t) => {
  const link = linkFor();
  link.answer('edit-gitlab-pipelines', { ok: true, kind: 'run', message: 'Pipeline started.', pipelineId: 41 });
  const screen = await show(t, link);
  await screen.press('n', 'ctrl+s');
  assert.match(await screen.frame(), /test › unit/);
  const before = link.callsOf('get-gitlab-pipelines').length;
  await screen.press('escape');
  assert.match(await screen.frame(), /#41 main/);
  assert.equal(link.callsOf('get-gitlab-pipelines').length, before + 1);
});

/** A job by its id: the one run again is another. */
const byJob = (_project: unknown, _folder: unknown, params: unknown): unknown => ({ ok: true, job: field(params, 'jobId') === 77 ? job({ id: 77, name: 'again' }) : job({ name: 'lint' }), commit: null, pipeline: null });

test('a job run again takes the place of the old one, and escape goes back to the pipeline', async (t) => {
  const link = linkFor();
  link.answer('get-gitlab-job', byJob);
  link.answer('edit-gitlab-pipelines', { ok: true, kind: 'retry-job', message: 'Job run again.', jobId: 77 });
  const screen = await show(t, link);
  await screen.press('return', 'return');
  assert.match(await screen.frame(), /test › lint/);
  await screen.press('.', 'return', 'y');
  assert.match(await screen.frame(), /test › again/);
  await screen.press('escape');
  const frame = await screen.frame();
  assert.match(frame, /test › unit/);
  assert.doesNotMatch(frame, /test › lint/);
});
