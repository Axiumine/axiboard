// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page: its facts, its log and what may be done with it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { JobRow } from '@axiboard/shared/remote/dto-gitlab';
import { JobPage } from '../../../src/views/gitlab/job-page';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { choose, field, job } from './fixtures';

const COMMIT = { shortId: 'abc123', title: 'Fix the thing', author: 'Ann', webUrl: null };

const FULL = job({
  duration: 65,
  runner: { id: 1, description: 'fast runner', shared: false, online: true },
  failureReason: 'script_failure',
  tags: ['linux', 'docker'],
  artifacts: [{ fileType: 'archive', filename: 'artifacts.zip', size: 10 }],
  hasArchive: true,
  webUrl: 'https://gitlab.example.com/g/p/-/jobs/31',
});

const RAW_LOG = 'section_start:1:setup\r\u001b[0KSet up\nhello';

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly sent: () => unknown[];
  /** The jobs the page asked to show in its place. */
  readonly opened: number[];
}

interface Given {
  readonly log?: unknown;
  readonly options?: FakeLinkOptions;
  readonly answer?: unknown;
  readonly edit?: unknown;
  readonly focused?: boolean;
}

async function show(t: TestContext, shown: JobRow, { log = { ok: true, text: RAW_LOG, truncated: true }, options, answer, edit = { ok: true }, focused = true }: Given = {}): Promise<Shown> {
  const link = createFakeLink(
    {
      'get-gitlab-job': answer ?? { ok: true, job: shown, commit: shown === FULL ? COMMIT : null, pipeline: null },
      'get-gitlab-job-log': log,
      'edit-gitlab-pipelines': edit,
      'prepare-gitlab-download': { ok: false, error: 'nothing to download' },
    },
    options,
  );
  const opened: number[] = [];
  const screen = await renderInShell(<JobPage repo={REF} jobId={shown.id} focused={focused} onJob={(id) => opened.push(id)} />, createHosts(link, 'gitlab.pipelines', {}), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  return { screen, link, opened, sent: () => link.callsOf('edit-gitlab-pipelines').map((params) => params[2]) };
}

/** Opens the actions and takes the one at `at`. */
async function action(screen: Rendered, at: number): Promise<void> {
  await screen.press('.');
  await choose(screen, at);
}

test('a job shows what it did and its log, sections marked', async (t) => {
  const { screen } = await show(t, FULL);
  const frame = await screen.frame();
  for (const part of [/test › unit/, /Passed · main · 1m 5s · fast runner · linux, docker/, /abc123 · Fix the thing · Ann/, /Artifacts: artifacts\.zip/, /Only the end of the log is shown\. Download the log for all of it\./, /▾ Set up/, /hello/]) assert.match(frame, part);
  assert.doesNotMatch(frame, /The job script failed/);
});

test('a finished job can be run again, after a yes', async (t) => {
  const { screen, sent } = await show(t, FULL);
  await action(screen, 0);
  assert.match(await screen.frame(), /Run the job again/);
  await screen.press('n');
  assert.deepEqual(sent(), []);
  await action(screen, 0);
  await screen.press('y');
  assert.deepEqual(sent(), [{ kind: 'retry-job', jobId: 31 }]);
});

test('the log and the artifacts are asked to be saved, and a failure is said', async (t) => {
  const { screen, link } = await show(t, FULL);
  for (const [at, what, name] of [
    [1, 'log', 'unit'],
    [2, 'artifacts', 'unit-artifacts'],
  ] as const) {
    await action(screen, at);
    assert.match(await screen.frame(), /Save a copy/);
    await screen.press('return');
    assert.deepEqual(link.callsOf('prepare-gitlab-download').at(-1)?.[2], { jobId: 31, what, name });
    assert.match(await screen.frame(), /nothing to download/);
  }
});

test('artifacts are deleted and a job erased only after a yes, and its link is copied', async (t) => {
  const { screen, sent } = await show(t, FULL);
  await action(screen, 3);
  assert.match(await screen.frame(), /Delete the artifacts of unit\? They cannot be recovered\./);
  await screen.press('n');
  await action(screen, 4);
  assert.match(await screen.frame(), /This removes the log and the artifacts of the job\./);
  await screen.press('n');
  assert.deepEqual(sent(), []);
  await action(screen, 3);
  await screen.press('y');
  await action(screen, 4);
  await screen.press('y');
  assert.deepEqual(sent(), [
    { kind: 'delete-artifacts', jobId: 31 },
    { kind: 'erase-job', jobId: 31 },
  ]);
  await action(screen, 5);
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
});

test('a job with an archive alone offers to delete it', async (t) => {
  const { screen } = await show(t, job({ hasArchive: true }));
  await screen.press('.');
  assert.match(await screen.frame(), /Delete artifacts…/);
});

test('a running job can be cancelled, and says it has no output yet', async (t) => {
  const { screen, sent } = await show(t, job({ status: 'running' }), { log: { ok: true, text: '', truncated: false } });
  const frame = await screen.frame();
  assert.match(frame, /Running · main/);
  assert.match(frame, /No output yet/);
  assert.doesNotMatch(frame, /Only the end|Artifacts:/);
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Cancel job/);
  assert.doesNotMatch(menu, /Erase job|Copy link|artifacts/);
  await screen.press('return', 'y');
  assert.deepEqual(sent(), [{ kind: 'cancel-job', jobId: 31 }]);
});

test('a manual job is started, and with no downloads there are none to offer', async (t) => {
  const { screen, sent } = await show(t, job({ status: 'manual' }), { options: { missing: ['prepare-gitlab-download'] } });
  await screen.press('.');
  const menu = await screen.frame();
  assert.doesNotMatch(menu, /Download the job|Erase job/);
  await screen.press('return', 'y');
  assert.deepEqual(sent(), [{ kind: 'play-job', jobId: 31 }]);
});

test('an erased job cannot be erased again, and has no log', async (t) => {
  const { screen } = await show(t, job({ erasedAt: '2026-01-02T00:00:00Z' }), { log: { ok: true, text: '', truncated: false } });
  assert.match(await screen.frame(), /This job has no log\./);
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Download the job's log/);
  assert.doesNotMatch(menu, /Erase job/);
});

test('an answer with no job shows nothing, and r reads again', async (t) => {
  const { screen, link } = await show(t, job(), { answer: { ok: true } });
  await screen.press('.');
  assert.doesNotMatch(await screen.frame(), /Run the job/);
  await screen.press('r');
  assert.equal(link.callsOf('get-gitlab-job').length, 2);
  // "r" reads the log again too.
  assert.equal(link.callsOf('get-gitlab-job-log').length, 2);
});

test('the parameters name the job', async (t) => {
  const { screen, link } = await show(t, job());
  await screen.settle();
  assert.equal(field(link.callsOf('get-gitlab-job')[0]?.[2], 'jobId'), 31);
});

test('a job run again is another job, and that one is shown', async (t) => {
  const { screen, opened } = await show(t, FULL, { edit: { ok: true, kind: 'retry-job', message: 'Job run again.', jobId: 77 } });
  await action(screen, 0);
  await screen.press('y');
  assert.deepEqual(opened, [77]);
});

test('the log is read once more when its job ends', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let status = 'running';
  const answer = () => ({ ok: true, job: job({ status }), commit: null, pipeline: null });
  const { screen, link } = await show(t, job({ status: 'running' }), { answer });
  status = 'failed';
  const before = link.callsOf('get-gitlab-job-log').length;
  await screen.run(() => t.mock.timers.tick(5000));
  assert.match(await screen.frame(), /Failed/);
  assert.equal(link.callsOf('get-gitlab-job-log').length, before + 2);
});

test('a read that fails is said, with no ok in the answer as the engine gives it', async (t) => {
  const { screen } = await show(t, job(), { log: { error: 'Too many requests', code: 'rate-limit' } });
  assert.match(await screen.frame(), /Too many requests/);
});

test('a running job that does not have the keyboard is not read again by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { screen, link } = await show(t, job({ status: 'running' }), { focused: false });
  await screen.frame();
  t.mock.timers.tick(60_000);
  await screen.frame();
  assert.equal(link.callsOf('get-gitlab-job').length, 1);
});

test('a failed job says why, and its log folds at its sections and is searched', async (t) => {
  const log = { ok: true, text: 'section_start:1:setup[collapsed=true]\r\u001b[0KSet up\n\u001b[31mbroken pipe\u001b[0m\nsection_end:2:setup\rafter', truncated: false };
  const { screen } = await show(t, job({ status: 'failed', failureReason: 'script_failure' }), { log });
  const folded = await screen.frame();
  assert.match(folded, /The job script failed\./);
  assert.match(folded, /▸ Set up/);
  assert.doesNotMatch(folded, /broken pipe/);
  await screen.press('/');
  await screen.type('broken');
  assert.match(await screen.frame(), /1 of 1/);
  assert.match(await screen.frame(), /broken pipe/);
  await screen.press('escape', 'e');
  assert.match(await screen.frame(), /broken pipe/);
});

test('the log of a running job is followed until the cursor is moved up', async (t) => {
  const { screen } = await show(t, job({ status: 'running' }), { log: { ok: true, text: 'one\ntwo\nthree', truncated: false } });
  assert.match(await screen.frame(), /Following the end/);
  assert.match(await screen.frame(), /› 3 {2}three/);
  await screen.press('up');
  assert.doesNotMatch(await screen.frame(), /Following the end/);
  await screen.press('f');
  assert.match(await screen.frame(), /Following the end/);
  await screen.press('f');
  assert.doesNotMatch(await screen.frame(), /Following the end/);
});
