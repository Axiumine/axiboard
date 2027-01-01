// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Checks tab and a job's log (pull-checks.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CheckLog, PullChecks } from '../../../src/views/github/pull-checks';
import { harness, REF } from '../../support/forges';
import { aCheck, contextOf, editsOf, mount } from './pull-fixtures';

const CHECKS = {
  ok: true,
  checks: [aCheck({ required: true, startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:01:05Z' }), aCheck({ id: 12, name: 'test', bucket: 'fail' }), aCheck({ kind: 'status', id: null, name: 'deploy', group: '', runId: null, bucket: 'pending', status: 'IN_PROGRESS', url: '', actions: false })],
  summary: { pass: 1, fail: 1, pending: 1, skipped: 0, cancelled: 0 },
};

test('the checks of a job offer its log, running it again and its address', async (t) => {
  const h = harness({ 'get-pull-request-checks': CHECKS, 'edit-pull-request': { ok: true } }, ['0', '1', '2', '4', null]);
  const logs: unknown[] = [];
  const screen = await mount(t, <PullChecks context={contextOf(h)} number={1} focused onLog={(id, name) => logs.push([id, name])} />, h);
  const frame = await screen.frame();
  assert.match(frame, /1 failing, 1 in progress, 1 successful/);
  assert.match(frame, /CI · pass · 1m 5s · required/);

  await screen.press('l', 'return');
  assert.deepEqual(h.asked[0]?.titles, ['Show log', 'Re-run this job', 'Re-run failed jobs', 'Open in Actions', 'Details: copy the address']);
  assert.deepEqual(logs, [
    [11, 'build'],
    [11, 'build'],
  ]);
  await screen.press('return', 'return', 'return');
  assert.deepEqual(editsOf(h), [
    { kind: 'rerun-job', jobId: 11 },
    { kind: 'rerun', runId: 7, failedOnly: true },
  ]);
  assert.equal(h.sent[0]?.done, 'Started again.');
  assert.deepEqual(h.copied, ['https://example.test/check']);

  // A commit status has no log, no run and no address: its menu is empty.
  await screen.press('down', 'down');
  assert.ok(!screen.hints().some((hint) => hint.label === 'log'));
  await screen.press('return');
  assert.deepEqual(h.asked[4]?.titles, []);
});

test('no check, and r reads again', async (t) => {
  const h = harness({ 'get-pull-request-checks': { ok: true } });
  const screen = await mount(t, <PullChecks context={contextOf(h)} number={1} focused onLog={() => undefined} />, h);
  assert.match(await screen.frame(), /No checks on the last commit\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'log'));
  await screen.press('r');
  assert.equal(h.link.callsOf('get-pull-request-checks').length, 2);
});

test('a job log shows its lines, or that there is no output', async (t) => {
  const h = harness({ 'get-pull-request-job-log': { ok: true, text: 'first line' } });
  const screen = await mount(t, <CheckLog repo={REF} jobId={11} focused />, h);
  assert.match(await screen.frame(), /first line/);
  assert.deepEqual(h.link.callsOf('get-pull-request-job-log')[0]?.[2], { jobId: 11 });
  await screen.press('r');
  assert.equal(h.link.callsOf('get-pull-request-job-log').length, 2);

  const none = harness({ 'get-pull-request-job-log': { ok: true } });
  const empty = await mount(t, <CheckLog repo={REF} jobId={12} focused />, none);
  assert.match(await empty.frame(), /No output yet/);

  // Folded as GitHub has it, searched as every log, and a cut one says so.
  const long = harness({ 'get-pull-request-job-log': { ok: true, text: '##[group]Install\nnpm ci\n##[endgroup]', truncated: true } });
  const cut = await mount(t, <CheckLog repo={REF} jobId={13} focused />, long);
  assert.match(await cut.frame(), /Only the end of the log is shown\./);
  assert.doesNotMatch(await cut.frame(), /npm ci/);
  await cut.press('return');
  assert.match(await cut.frame(), /npm ci/);
});
