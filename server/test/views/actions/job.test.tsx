// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a job, the log of a step and the log of the whole job.
import type { Job, Step } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { JobLog, JobPage, plainLog, StepLog, type JobPlaces } from '../../../src/views/github/actions-job';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { choose, copies, mount, notices, pickId, shows, tempFolder, titles, until, write } from './drive';
import { download, job, step, SITE } from './fixtures';

const FILE = download('job.log');
const STEPS = [step(), step({ number: 2, name: 'Test', status: 'in_progress', conclusion: null, completedAt: null }), step({ number: 3, name: 'Publish', status: 'queued', conclusion: null, startedAt: null, completedAt: null })];
const ANNOTATION = { path: 'a.ts', startLine: 1, endLine: 1, title: '', details: '', url: '' };

const answers = (read: Job, over: Answers = {}): Answers => ({
  'get-actions-job': {
    ok: true,
    job: read,
    rate: null,
    annotations: [
      { ...ANNOTATION, level: 'failure', message: 'It broke' },
      { ...ANNOTATION, level: 'warning', message: 'It bends' },
    ],
  },
  'edit-actions': { ok: true, kind: 'rerun-job', message: 'Done' },
  'prepare-actions-log': FILE.prepare,
  'read-download-chunk': FILE.chunk,
  'discard-download': { ok: true },
  ...over,
});

async function page(t: TestContext, read: Job, options: FakeLinkOptions = {}, over: Answers = {}) {
  const went: unknown[][] = [];
  const places: JobPlaces = {
    step: (of: Job, one: Step) => went.push(['step', of.id, one.number]),
    log: (of) => went.push(['log', of.id]),
  };
  const link = createFakeLink(answers(read, over), options);
  const screen = await mount(t, <JobPage repo={REF} jobId={31} focused places={places} />, link);
  return { screen, link, went };
}

test('a job shows its annotations and steps, and opens the log of a finished one', async (t) => {
  const { screen, link, went } = await page(t, job({ steps: STEPS }));
  const said = notices(t, screen);
  await shows(screen, 'runner-one', 'linux', 'failure: It broke', 'warning: It bends', '1. Set up', '2. Test', '3. Publish');
  await screen.press('return');
  assert.deepEqual(went, [['step', 31, 1]]);
  await screen.press('down', 'return');
  assert.equal(said.at(-1), 'This step is running. GitHub gives its log once it has finished.');
  await screen.press('down', 'return');
  assert.equal(said.at(-1), 'This step has not started yet.');
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-job').length, 2);
});

test('a finished job shows its whole log, is run again and gives its address', async (t) => {
  const { screen, link, went } = await page(t, job());
  const copied = copies(t, screen);
  await screen.press('.');
  assert.deepEqual(titles(screen), ['Show the whole log', 'Re-run job…', 'Download log', 'Copy the address']);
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
  assert.deepEqual(titles(screen), ['Show the whole log', 'Re-run job…', 'Copy the address']);
});

test('a running job offers only its address, and says it has no step yet', async (t) => {
  const { screen } = await page(t, job({ status: 'in_progress', conclusion: null, completedAt: null, steps: [] }));
  await shows(screen, 'This job has not started its steps yet.');
  await screen.press('.');
  assert.deepEqual(titles(screen), ['Copy the address']);
});

test('a skipped job and a job with no steps say which they are', async (t) => {
  const skipped = await page(t, job({ conclusion: 'skipped', steps: [] }));
  await shows(skipped.screen, 'This job was skipped: it ran no steps.');
  const bare = await page(t, job({ steps: [] }));
  await shows(bare.screen, 'This job has no steps.');
});

test('a job that cannot be read says so', async (t) => {
  const { screen } = await page(t, job(), {}, { 'get-actions-job': { ok: false } });
  await shows(screen, 'Error: The job could not be read.');
});

test('the marks of a log are read', () => {
  assert.equal(plainLog('##[group]Install\nnpm ci\n##[endgroup]\ndone\n'), '▸ Install\nnpm ci\ndone');
});

async function stepLog(t: TestContext, answer: unknown, of: Job = job()) {
  const link = createFakeLink({ 'get-actions-step-log': answer });
  const screen = await mount(t, <StepLog repo={REF} job={of} step={step()} focused />, link);
  return { screen, link };
}

test('the log of a step shows, and r reads it again', async (t) => {
  const { screen, link } = await stepLog(t, { ok: true, text: '##[group]Install\nnpm ci', truncated: false });
  await shows(screen, 'build · Set up', '▸ Install', 'npm ci');
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-step-log').length, 2);
  assert.deepEqual(link.callsOf('get-actions-step-log')[0]?.[2], { jobId: 31, step: 1 });
});

test('a log GitHub does not have yet is empty, with why', async (t) => {
  const { screen } = await stepLog(t, { ok: false, pending: true });
  await shows(screen, 'GitHub has no log for this step');
});

test('a log that cannot be read says so', async (t) => {
  const { screen } = await stepLog(t, { ok: false, error: 'No such job' });
  await shows(screen, 'Error: No such job');
});

test('the log of the whole job shows', async (t) => {
  const link = createFakeLink({ 'get-actions-job-log': { ok: true, text: 'all of it' } });
  const screen = await mount(t, <JobLog repo={REF} job={job()} focused />, link);
  await shows(screen, 'build · log', 'all of it');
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

test('a log that was cut says that its end is shown', async (t) => {
  const step = await stepLog(t, { ok: true, text: 'the end', truncated: true });
  await shows(step.screen, 'Only the end of the log is shown.', 'the end');
  const link = createFakeLink({ 'get-actions-job-log': { ok: true, text: 'the last lines', truncated: true } });
  const whole = await mount(t, <JobLog repo={REF} job={job()} focused />, link);
  await shows(whole, 'Only the end of the log is shown.', 'the last lines');
});
