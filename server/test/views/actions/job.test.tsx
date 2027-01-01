// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a job, with its steps unfolding on their logs, and the log of the whole job.
import type { Job } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { JobLog, JobPage, type JobPlaces } from '../../../src/views/github/actions-job';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { choose, copies, hides, mount, notices, pickId, shows, tempFolder, titles, until, write } from './drive';
import { download, job, step, SITE } from './fixtures';

const FILE = download('job.log');
const STEPS = [step(), step({ number: 2, name: 'Test', status: 'in_progress', conclusion: null, completedAt: null }), step({ number: 3, name: 'Publish', status: 'queued', conclusion: null, startedAt: null, completedAt: null })];
const ANNOTATION = { path: 'a.ts', startLine: 1, endLine: 1, title: '', details: '', url: '' };
const LOG = '2026-01-02T10:00:00.1234567Z ##[group]Install\nnpm ci\n##[endgroup]\nthe step ran';
const RUNNING = 'This step is running. GitHub gives its log once it has finished.';
const MISSING = 'GitHub has no log for this step';

const answers = (read: Job, over: Answers = {}): Answers => ({
  'get-actions-job': {
    ok: true,
    job: read,
    rate: null,
    annotations: [
      { ...ANNOTATION, level: 'failure', message: 'It broke\nat line one' },
      { ...ANNOTATION, level: 'warning', message: 'It bends' },
    ],
  },
  'get-actions-step-log': { ok: true, text: LOG, truncated: false },
  'edit-actions': { ok: true, kind: 'rerun-job', message: 'Done' },
  'prepare-actions-log': FILE.prepare,
  'read-download-chunk': FILE.chunk,
  'discard-download': { ok: true },
  ...over,
});

async function page(t: TestContext, read: Job, options: FakeLinkOptions = {}, over: Answers = {}) {
  const went: unknown[][] = [];
  const places: JobPlaces = { log: (of) => went.push(['log', of.id]) };
  const link = createFakeLink(answers(read, over), options);
  const screen = await mount(t, <JobPage repo={REF} jobId={31} focused places={places} />, link);
  const stepReads = () => link.callsOf('get-actions-step-log').map((call) => call[2]);
  return { screen, link, went, stepReads };
}

test('a job shows its annotations and steps, and a finished one unfolds on its log', async (t) => {
  const { screen, link, stepReads } = await page(t, job({ steps: STEPS }));
  await shows(screen, 'runner-one', 'linux', 'Annotations 2', 'failure: It broke', 'at line one', 'warning: It bends', '▸ ✓ 1. Set up', '▾ ● 2. Test', '▸ ○ 3. Publish', RUNNING);
  assert.deepEqual(stepReads(), []);
  // Past the annotations, on the first step.
  await screen.press('down', 'down', 'down', 'down', 'return');
  await shows(screen, '▾ ✓ 1. Set up', '▸ Install', 'the step ran');
  await hides(screen, 'npm ci');
  assert.deepEqual(stepReads(), [{ jobId: 31, step: 1 }]);
  await screen.press('return');
  await hides(screen, 'the step ran');
  await screen.press('space');
  await shows(screen, 'the step ran');
  assert.equal(stepReads().length, 1);
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-job').length, 2);
});

test('a step unfolded while it waits stays open once it starts', async (t) => {
  let status = 'queued';
  const read = () => ({ ok: true, job: job({ status: 'in_progress', conclusion: null, steps: [step({ status, conclusion: null, completedAt: null })] }), annotations: [], rate: null });
  const { screen } = await page(t, job(), {}, { 'get-actions-job': read });
  await screen.press('return');
  await shows(screen, '▾', 'This step has not started yet.');
  status = 'in_progress';
  await screen.press('r');
  await shows(screen, '▾', RUNNING);
});

test('a step that has not started says so', async (t) => {
  const { screen } = await page(t, job({ steps: STEPS }));
  await screen.press('end', 'return');
  await shows(screen, 'This step has not started yet.');
});

test('a failed step is open from the start, with its groups folded, and a cut log says so', async (t) => {
  const { screen, stepReads } = await page(t, job({ steps: [step({ conclusion: 'failure' })] }), {}, { 'get-actions-step-log': { ok: true, text: LOG, truncated: true } });
  await shows(screen, '▾ ✕ 1. Set up', 'Only the end of the log is shown.', '▸ Install', 'the step ran');
  assert.equal(stepReads().length, 1);
});

test('the menu unfolds and folds every step, and shows the time of each line', async (t) => {
  const { screen } = await page(t, job({ steps: [step()] }));
  await screen.press('.');
  await choose(screen, 'Expand all steps');
  await shows(screen, 'npm ci');
  await screen.press('.');
  await choose(screen, 'Show timestamps');
  await shows(screen, '10:00:00');
  await screen.press('.');
  await choose(screen, 'Hide timestamps');
  await hides(screen, '10:00:00');
  await screen.press('.');
  await choose(screen, 'Collapse all steps');
  await hides(screen, 'npm ci', 'the step ran');
});

test('a finished job shows its whole log, is run again and gives its address', async (t) => {
  const { screen, link, went } = await page(t, job());
  const copied = copies(t, screen);
  await screen.press('.');
  assert.deepEqual(titles(screen), ['Show the whole log', 'Show timestamps', 'Expand all steps', 'Collapse all steps', 'Re-run job…', 'Download log', 'Copy the address']);
  await choose(screen, 'Show the whole log');
  assert.deepEqual(went, [['log', 31]]);
  await screen.press('.');
  await choose(screen, 'Re-run job…');
  await pickId(screen, null);
  await screen.press('.');
  await choose(screen, 'Re-run job…');
  await choose(screen, 'Re-run job');
  await screen.press('.');
  await choose(screen, 'Re-run job…');
  await choose(screen, 'With debug logging');
  assert.deepEqual(
    link.callsOf('edit-actions').map((call) => call[2]),
    [
      { kind: 'rerun-job', jobId: 31 },
      { kind: 'rerun-job', jobId: 31, debug: true },
    ],
  );
  await screen.press('.');
  await choose(screen, 'Copy the address');
  assert.deepEqual(copied, [`${SITE}/actions/runs/11/job/31`]);
});

test('the log of a job is downloaded', async (t) => {
  const { screen, link } = await page(t, job());
  const folder = await tempFolder(t);
  const said = notices(t, screen);
  await screen.press('.');
  await choose(screen, 'Download log');
  await write(screen, folder);
  await until(screen, () => said.some((one) => one.startsWith('Saved to')));
  assert.equal(await readFile(path.join(folder, 'job.log'), 'utf8'), 'abc');
  assert.deepEqual(link.callsOf('prepare-actions-log')[0]?.[2], { jobId: 31 });
});

test('an engine that prepares no log offers no download', async (t) => {
  const { screen } = await page(t, job(), { missing: ['prepare-actions-log'] });
  await screen.press('.');
  assert.equal(titles(screen).includes('Download log'), false);
});

test('a running job offers no re-run, and says it has no step yet', async (t) => {
  const { screen } = await page(t, job({ status: 'in_progress', conclusion: null, completedAt: null, steps: [] }), {}, { 'get-actions-job': { ok: true, job: job({ status: 'in_progress', conclusion: null, completedAt: null, steps: [] }), annotations: [], rate: null } });
  await shows(screen, 'This job has not started its steps yet.');
  await screen.press('.');
  assert.deepEqual(titles(screen), ['Show timestamps', 'Expand all steps', 'Collapse all steps', 'Copy the address']);
});

test('a skipped job and a job with no steps say which they are', async (t) => {
  const bare = (conclusion: string) => ({ 'get-actions-job': { ok: true, job: job({ conclusion, steps: [] }), annotations: [], rate: null } });
  const skipped = await page(t, job(), {}, bare('skipped'));
  await shows(skipped.screen, 'This job was skipped: it ran no steps.');
  const none = await page(t, job(), {}, bare('success'));
  await shows(none.screen, 'This job has no steps.');
});

test('a nearly used GitHub budget is said', async (t) => {
  const { screen } = await page(t, job(), {}, { 'get-actions-job': { ok: true, job: job(), annotations: [], rate: { limit: 5000, remaining: 3, resetAt: null } } });
  await shows(screen, '3 requests left');
});

test('a job that cannot be read says so', async (t) => {
  const { screen } = await page(t, job(), {}, { 'get-actions-job': { ok: false } });
  await shows(screen, 'Error: The job could not be read.');
});

/** A job of one failed step, so that its log is read at once. */
const failed = (t: TestContext, answer: unknown) => page(t, job({ steps: [step({ conclusion: 'failure' })] }), {}, { 'get-actions-step-log': answer });

const NO_LOG: readonly (readonly [unknown, string])[] = [
  [{ ok: false, pending: true }, MISSING],
  [{ ok: false, error: 'No such job' }, 'No such job'],
  [{ ok: false }, 'The log could not be read.'],
  [{ ok: true, text: '', truncated: false }, MISSING],
  [
    () => {
      throw new Error('The line is gone');
    },
    'The line is gone',
  ],
];

test('a step whose log does not come says why, and r asks again', async (t) => {
  for (const [answer, why] of NO_LOG) {
    const { screen, stepReads } = await failed(t, answer);
    await shows(screen, why);
    await screen.press('r');
    assert.equal(stepReads().length, 2);
  }
});

test('the log of the whole job shows, its groups folded', async (t) => {
  const link = createFakeLink({ 'get-actions-job-log': { ok: true, text: '##[group]Install\nnpm ci\n##[endgroup]\nall of it' } });
  const screen = await mount(t, <JobLog repo={REF} job={job()} focused />, link);
  await shows(screen, 'build · log', '▸ Install', 'all of it');
  await hides(screen, 'npm ci');
});

const UNREADABLE: readonly (readonly [unknown, string])[] = [
  [{ ok: false, error: 'It is gone' }, 'It is gone'],
  [{}, 'The log could not be read.'],
  [null, 'The log could not be read.'],
  ['nothing', 'The log could not be read.'],
];

test('an answer with no text is why the log of a job does not show', async (t) => {
  for (const [answer, why] of UNREADABLE) {
    const link = createFakeLink({ 'get-actions-job-log': answer });
    const screen = await mount(t, <JobLog repo={REF} job={job()} focused />, link);
    await shows(screen, `Error: ${why}`);
    assert.equal(link.callsOf('get-actions-job-log').length, 1);
  }
});

test('a whole log that was cut says that its end is shown, and an empty one has no output', async (t) => {
  const link = createFakeLink({ 'get-actions-job-log': { ok: true, text: 'the last lines', truncated: true } });
  const whole = await mount(t, <JobLog repo={REF} job={job()} focused />, link);
  await shows(whole, 'Only the end of the log is shown.', 'the last lines');
  const empty = await mount(t, <JobLog repo={REF} job={job()} focused />, createFakeLink({ 'get-actions-job-log': { ok: true, text: '' } }));
  await shows(empty, 'No output yet');
});
