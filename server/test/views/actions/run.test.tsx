// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a run: its summary, jobs, annotations and artifacts, its menu, its attempts and its downloads.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { RunPage, type ReadRun, type RunPagePlaces } from '../../../src/views/github/actions-run';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { REF } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { asked, choose, confirm, hides, isAsking, mount, notices, pickId, shows, tempFolder, titles, until, write } from './drive';
import { deployment, download, job, run, runAnswer, workflowsAnswer, type ReadRunAnswer } from './fixtures';

const FILE = download('run.zip');

const FULL: ReadRunAnswer = runAnswer({
  run: run({ conclusion: 'failure' }),
  attempt: 2,
  attempts: 3,
  jobs: [job(), job({ id: 32, name: 'test', conclusion: 'failure' }), job({ id: 33, name: 'publish', conclusion: 'skipped' })],
  workflow: {
    jobs: [
      { key: 'build', name: 'build', needs: [], matrix: false, uses: null },
      { key: 'test', name: 'test', needs: ['build'], matrix: false, uses: null },
    ],
    error: null,
    dynamic: false,
  },
  annotations: {
    32: {
      total: 3,
      items: [
        { path: 'src/a.ts', startLine: 3, endLine: 3, level: 'failure', title: 'Lint', message: 'A bad thing', details: '', url: '' },
        { path: 'src/b.ts', startLine: null, endLine: null, level: 'warning', title: '', message: 'An old thing', details: '', url: '' },
        { path: '', startLine: null, endLine: null, level: 'notice', title: 'Runner', message: 'A slow runner', details: '', url: '' },
      ],
    },
  },
  artifacts: [
    { id: 41, name: 'report', size: 2048, digest: null, expiresAt: '2030-01-02T10:00:00Z' },
    { id: 42, name: 'binary', size: 10, digest: null, expiresAt: null },
  ],
  pendingDeployments: [deployment(true)],
  approvals: [{ state: 'approved', user: 'bo', comment: 'Go on', environments: ['staging'] }],
});

const answers = (read: unknown = FULL, over: Answers = {}): Answers => ({
  'get-actions-run': read,
  'get-actions-workflows': workflowsAnswer(),
  'edit-actions': { ok: true, kind: 'x', message: 'Done' },
  'prepare-actions-artifact': FILE.prepare,
  'prepare-actions-log': FILE.prepare,
  'read-download-chunk': FILE.chunk,
  'discard-download': { ok: true },
  ...over,
});

async function page(t: TestContext, given: Answers = answers(), options: FakeLinkOptions = {}) {
  const went: unknown[][] = [];
  const reviewed: ReadRun[] = [];
  const places: RunPagePlaces = {
    file: (file, ref) => went.push(['file', file, ref]),
    job: (jobId) => went.push(['job', jobId]),
    review: (read) => reviewed.push(read),
  };
  const link = createFakeLink(given, options);
  const screen = await mount(t, <RunPage repo={REF} runId={11} focused places={places} />, link);
  return { screen, link, went, reviewed };
}

/** Answers the folder a download is saved in, and waits until it is there. */
async function saveInto(t: TestContext, screen: Rendered): Promise<void> {
  const folder = await tempFolder(t);
  const said = notices(t, screen);
  await write(screen, folder);
  await until(screen, () => said.some((one) => one.startsWith('Saved to')));
  assert.equal(await readFile(path.join(folder, 'run.zip'), 'utf8'), 'abc');
}

test('the summary, the jobs and the review of what waits', async (t) => {
  const { screen, link, went, reviewed } = await page(t);
  await shows(screen, 'Fix the parser', 'attempt 2 of 3', 'bo approved · staging · Go on', 'Waiting for review: production (v)');
  await shows(screen, 'Jobs 3', 'Annotations 3', 'Artifacts 2', 'needs build', 'publish');
  await screen.press('down', 'return', 'v', 'r');
  assert.deepEqual(went, [['job', 32]]);
  assert.deepEqual(reviewed, [FULL]);
  assert.equal(link.callsOf('get-actions-run').length, 2);
});

const MATRIX = runAnswer({
  run: run({ status: 'in_progress', conclusion: null }),
  jobs: [job({ name: 'lint' }), job({ id: 41, name: 'test (a)' }), job({ id: 42, name: 'test (b)', status: 'in_progress', conclusion: null, completedAt: null }), job({ id: 43, name: 'deploy-prod / push' }), job({ id: 44, name: 'stray' })],
  workflow: {
    jobs: [
      { key: 'lint', name: 'lint', needs: [], matrix: false, uses: null },
      { key: 'test', name: 'test', needs: ['lint'], matrix: true, uses: null },
      { key: 'deploy', name: 'deploy-prod', needs: ['test'], matrix: false, uses: './deploy.yml' },
      { key: 'later', name: 'later', needs: ['deploy'], matrix: false, uses: null },
      { key: 'none', name: 'none', needs: ['deploy'], matrix: true, uses: null },
    ],
    error: 'it has anchors',
    dynamic: false,
  },
  rate: { limit: 5000, remaining: 7, resetAt: null },
});

test('the graph goes stage by stage, a matrix and a reusable workflow as boxes that open on their jobs', async (t) => {
  const { screen, went } = await page(t, answers(MATRIX));
  const said = notices(t, screen);
  await shows(screen, 'Stage 1', 'Stage 2', 'Stage 4', 'Other jobs', '▸ Matrix: test', '1 of 2 jobs completed', 'needs lint', '▸ deploy-prod', 'later', 'Not started', 'stray', 'The graph follows the jobs GitHub lists: it has anchors', '7 requests left');
  // The heading is passed over: the first job, then the matrix, which opens.
  await screen.press('return', 'down', 'return');
  await shows(screen, '▾ Matrix: test', 'test (a)', 'test (b)');
  await screen.press('down', 'return', 'up', 'return');
  await hides(screen, 'test (a)');
  assert.deepEqual(went, [
    ['job', 31],
    ['job', 41],
  ]);
  await screen.press('down', 'down', 'return');
  assert.equal(said.at(-1), 'This job has not started yet.');
  // A matrix with no job yet has nothing to unfold.
  await screen.press('down', 'return');
  assert.equal(said.length, 2);
  await hides(screen, '▾ Matrix: none');
});

test('the usage gives the run time of each job and their sum', async (t) => {
  const waiting = job({ id: 32, name: 'queued', status: 'queued', conclusion: null, startedAt: null, completedAt: null });
  const { screen, went } = await page(t, answers(runAnswer({ jobs: [job(), waiting] })));
  await screen.press('left');
  await shows(screen, 'build', '45s', 'queued', '–', 'Total', "this is each job's run time");
  await screen.press('return', 'end', 'return');
  assert.deepEqual(went, [
    ['job', 31],
    ['job', 32],
  ]);
});

test('the annotations say where they are', async (t) => {
  const { screen } = await page(t);
  await screen.press('right');
  await shows(screen, 'A bad thing', 'Lint · src/a.ts:3', 'An old thing', 'src/b.ts', 'A slow runner');
});

test('an artifact is downloaded', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('right', 'right');
  await shows(screen, 'report', 'expires', 'binary');
  await screen.press('return');
  assert.deepEqual(titles(screen), ['Download report', 'Delete report']);
  await choose(screen, 'Download report');
  await saveInto(t, screen);
  assert.deepEqual(link.callsOf('prepare-actions-artifact')[0]?.[2], { artifactId: 41, name: 'report.zip' });
});

test('an artifact is deleted after a yes', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('right', 'right', 'return');
  await choose(screen, 'Delete report');
  assert.equal(asked(screen, 'confirm').title, 'Delete report?');
  await confirm(screen);
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], { kind: 'delete-artifact', artifactId: 41 });
});

test('an artifact offers nothing without the download and the right to write', async (t) => {
  const { screen } = await page(t, answers(FULL, { 'get-actions-workflows': workflowsAnswer([], { canWrite: false }) }), { missing: ['prepare-actions-artifact'] });
  await screen.press('right', 'right', 'return');
  assert.deepEqual(titles(screen), []);
  await pickId(screen, null);
  assert.equal(isAsking(screen), false);
});

test('another attempt is read when it is chosen', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('.');
  await choose(screen, 'Attempts…');
  assert.deepEqual(titles(screen), ['Latest #3', 'Attempt #2', 'Attempt #1']);
  assert.equal(asked(screen, 'pick').initial, '2');
  await pickId(screen, null);
  assert.equal(link.callsOf('get-actions-run').length, 1);
  await screen.press('.');
  await choose(screen, 'Attempts…');
  await choose(screen, 'Attempt #1');
  assert.deepEqual(link.callsOf('get-actions-run').at(-1)?.[2], { runId: 11, attempt: 1 });
});

test('the menu of the page downloads the logs', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('.');
  await choose(screen, 'Download log archive');
  await saveInto(t, screen);
  assert.deepEqual(link.callsOf('prepare-actions-log')[0]?.[2], { runId: 11, attempt: 2 });
});

test('a run with one attempt, nothing waiting and no log to download', async (t) => {
  const single = runAnswer({ pendingDeployments: [deployment(false)] });
  const { screen, reviewed } = await page(t, answers(single), { missing: ['prepare-actions-log'] });
  await screen.press('v', '.');
  assert.deepEqual(reviewed, []);
  assert.equal(titles(screen).includes('Attempts…'), false);
  assert.equal(titles(screen).includes('Download log archive'), false);
});

test('a run with nothing in it says so', async (t) => {
  const { screen, went } = await page(t, answers(runAnswer({ jobs: [] }), { 'get-actions-workflows': { ok: false } }));
  await shows(screen, 'No jobs yet.');
  await screen.press('right');
  await shows(screen, 'No annotations.');
  await screen.press('right');
  await shows(screen, 'No artifacts.');
  await screen.press('right');
  await shows(screen, 'No jobs yet.', "this is each job's run time");
  await hides(screen, 'Total');
  await screen.press('return');
  assert.deepEqual(went, []);
  await screen.press('.');
  assert.equal(titles(screen).includes('Delete workflow run'), false);
});

test('a run that cannot be read says so', async (t) => {
  const { screen } = await page(t, answers({ ok: false }));
  await shows(screen, 'Error: The run could not be read.');
});
