// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The jobs that have not started: their columns, the run of each and its link.
import type { PendingJob } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Pending } from '../../../src/views/github/actions-pending';
import { createFakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell } from '../../support/render-view';
import { asked, confirm, copies, hides, isAsking, mount, pickId, shows, titles } from './drive';
import { DONE, SITE } from './fixtures';

const pending = (over: Partial<PendingJob> = {}): PendingJob => ({
  key: 'a',
  runId: 11,
  attempt: 1,
  jobId: 31,
  workflow: 'CI',
  title: 'Fix the parser',
  job: 'build',
  branch: 'main',
  event: 'push',
  actor: 'ann',
  labels: ['linux', 'gpu'],
  state: 'queued',
  reason: 'no_runner',
  url: `${SITE}/jobs/31`,
  since: '2026-01-02T10:00:00Z',
  ...over,
});

const JOBS = [pending(), pending({ key: 'b', runId: 12, job: 'lint', reason: 'runners_busy', url: `${SITE}/jobs/32` })];

async function page(t: TestContext, jobs: PendingJob[] = JOBS, focused = true) {
  const runs: number[] = [];
  const link = createFakeLink({
    'get-actions-pending': { ok: true, owner: 'acme', repo: 'widgets', jobs, runs: jobs.length, truncated: false, runnersComplete: true, rate: null },
    'edit-actions': { ok: true, kind: 'cancel', message: 'Done' },
  });
  const screen = await mount(t, <Pending repo={REF} focused={focused} onRun={(runId) => runs.push(runId)} />, link);
  return { screen, link, runs };
}

test('each job says why it waits, opens its run and gives its link', async (t) => {
  const { screen, link, runs } = await page(t);
  const copied = copies(t, screen);
  await shows(screen, 'Pending jobs', '2 jobs · No runner', 'Waiting', 'Why', 'No runner matches', 'Runners busy', 'linux, gpu');
  await screen.press('return', '.', 'down', 'return', '.');
  assert.deepEqual(runs, [11, 12]);
  assert.deepEqual(copied, [`${SITE}/jobs/31`, `${SITE}/jobs/32`]);
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-pending').length, 2);
});

test('x cancels the run under the cursor after a yes, and k only moves', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('x');
  assert.equal(asked(screen, 'confirm').text, 'Cancel CI: build?');
  await confirm(screen);
  await screen.press('down', 'x');
  assert.equal(asked(screen, 'confirm').text, 'Cancel CI: lint?');
  await confirm(screen, false);
  await screen.press('k');
  assert.equal(isAsking(screen), false);
  assert.deepEqual(
    link.callsOf('edit-actions').map((call) => call[2]),
    [{ kind: 'cancel', runId: 11 }],
  );
});

test('the columns are chosen, all but the link', async (t) => {
  const { screen } = await page(t);
  await screen.press('c');
  assert.equal(
    titles(screen).some((title) => title.endsWith('Link')),
    false,
  );
  await pickId(screen, null);
  await shows(screen, 'Waiting');
  await screen.press('c');
  for (const id of ['state', 'title', 'repository', 'owner', 'waiting', DONE]) await pickId(screen, id);
  await shows(screen, 'State', 'queued', 'Title', 'Fix the parser', 'Repository', 'widgets', 'Owner', 'acme');
  await hides(screen, 'Waiting');
});

test('with no job waiting there is nothing to cancel or copy', async (t) => {
  const { screen } = await page(t, []);
  await shows(screen, '0 jobs', 'No job is waiting.');
  await screen.press('x', '.');
  assert.equal(isAsking(screen), false);
});

test('without the keyboard no key works', async (t) => {
  const { screen, runs } = await page(t, JOBS, false);
  await screen.press('return', 'x');
  assert.equal(isAsking(screen), false);
  assert.deepEqual(runs, []);
});

test('jobs of older runs that were not looked at are said to be missing', async (t) => {
  const link = createFakeLink({ 'get-actions-pending': { ok: true, owner: 'acme', repo: 'widgets', jobs: [], runs: 40, truncated: true, runnersComplete: true, rate: null } });
  const screen = await mount(t, <Pending repo={REF} focused onRun={() => undefined} />, link);
  await shows(screen, 'Only the newest 40 unfinished runs are looked at.');
});

test('the columns chosen are remembered, and C puts back the first ones', async (t) => {
  const { screen } = await page(t);
  await screen.press('c');
  for (const id of ['waiting', DONE]) await pickId(screen, id);
  await hides(screen, 'Waiting');
  assert.deepEqual(screen.hosts.stores.preferences.kept.get()['actionsPendingColumns'], ['reason', 'workflow', 'job', 'branch', 'event', 'actor', 'labels', 'link']);
  await screen.press('shift+c');
  await shows(screen, 'Waiting');
});

test('a remembered list of no columns is the first choice, and a nearly used budget is said', async (t) => {
  const link = createFakeLink({ 'get-actions-pending': { ok: true, owner: 'acme', repo: 'widgets', jobs: JOBS, runs: 2, truncated: false, runnersComplete: true, rate: { limit: 5000, remaining: 9, resetAt: null } } });
  for (const stored of [['nothing'], 'nothing']) {
    const hosts = createHosts(link, 'github.actions', { projectId: 'p1' });
    hosts.stores.preferences.kept.set((was) => ({ ...was, actionsPendingColumns: stored }));
    const screen = await renderInShell(<Pending repo={REF} focused onRun={() => undefined} />, hosts, { width: 250, height: 40 });
    t.after(screen.destroy);
    await shows(screen, 'Waiting', '9 requests left');
  }
});
