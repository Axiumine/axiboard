// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue view: what the queue does now, its keys, the log of a check, the dashboard and turning it on.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { MergeQueueStateDto } from '@axiboard/shared/remote/dto-merge-queue';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/merge-queue/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { failureOf, itemOf, setupOf, stateOf } from './fixtures';

const view = VIEWS[0];

const PENDING = [itemOf({ id: 'q1', title: 'Add login' }), itemOf({ id: 'v1', title: 'Fix typo', state: 'verifying' })];

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly acts: () => unknown[];
}

async function show(t: TestContext, state: MergeQueueStateDto, answers: Answers = {}, target: ViewTarget = { projectId: 'p1' }): Promise<Shown> {
  assert.ok(view);
  const link = createFakeLink({ 'get-merge-queue': state, 'merge-queue-action': { ok: true }, 'deactivate-merge-queue': { ok: true }, ...answers });
  const screen = await renderView(view, target, link, { width: 200, height: 40 });
  t.after(() => screen.destroy());
  return { screen, link, acts: () => link.callsOf('merge-queue-action').map((params) => params[1]) };
}

test('a queue waiting for a yes says so, and lands the commits it showed', async (t) => {
  const state = stateOf({ drain: 'awaiting-approval', landing: 'approve', problem: 'The push failed', mainFolder: 'Uncommitted changes.', items: PENDING });
  const { screen, acts } = await show(t, state);
  const frame = await screen.frame();
  const parts = [/Merge queue of repo/, /Nothing lands on main until you approve it\./, /wait for your yes before they land on main/, /Waiting for your yes: Add login, Fix typo\./, /The push failed/, /It is brought up by itself once that is solved\./, /rejected commit \(one at a time, two at most for a commit\): off/];
  for (const part of parts) assert.match(frame, part);
  await screen.press('a');
  assert.match(await screen.frame(), /Approve and land on main/);
  await screen.press('n', 'a', 'y', 'return');
  await screen.press('space', 'f');
  assert.deepEqual(acts(), [{ op: 'approve', entryIds: ['q1', 'v1'] }, { op: 'pause' }, { op: 'auto-fixer', on: true }]);
});

test('the queue is turned off after a yes, and read again when asked or told', async (t) => {
  const { screen, link } = await show(t, stateOf());
  await screen.press('x');
  assert.match(await screen.frame(), /Turn off the merge queue of this project\?/);
  await screen.press('n');
  assert.equal(link.callsOf('deactivate-merge-queue').length, 0);
  await screen.press('x', 'y');
  assert.deepEqual(link.callsOf('deactivate-merge-queue'), [['p1']]);
  const before = link.callsOf('get-merge-queue').length;
  await screen.press('r');
  await screen.run(() => link.emit('merge-queue-changed', 'p1'));
  assert.equal(link.callsOf('get-merge-queue').length, before + 2);
});

test('a stopped and paused queue of its own engine is tried again or resumed, with no dashboard', async (t) => {
  const { screen, acts, link } = await show(t, stateOf({ repository: null, paused: true, drain: 'stopped', autoFixer: true, ownEngine: true }));
  const frame = await screen.frame();
  assert.match(frame, /Paused: nothing is checked/);
  assert.match(frame, /for a commit\): on/);
  await screen.press('t', 'space', 'f', 'd', 'a');
  assert.deepEqual(acts(), [{ op: 'resume' }, { op: 'resume' }, { op: 'auto-fixer', on: false }]);
  assert.equal(link.callsOf('open-merge-queue-dashboard').length, 0);
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
});

test('a queue not read yet names no branch in its question', async (t) => {
  const { screen } = await show(t, stateOf({ target: null, drain: 'awaiting-approval' }));
  assert.match(await screen.frame(), /Reading the queue/);
  await screen.press('a');
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'Approve and land on ');
});

test('a queue that cannot be read cannot be paused', async (t) => {
  const { screen, acts } = await show(t, stateOf({ target: null, problem: 'git-mq failed' }));
  assert.match(await screen.frame(), /The queue cannot be read/);
  await screen.press('space', 't');
  assert.deepEqual(acts(), []);
});

test('d shows the dashboard and shift+tab leaves it', async (t) => {
  const { screen, link } = await show(t, stateOf(), { 'open-merge-queue-dashboard': { id: 'd1' }, 'resize-merge-queue-dashboard': { ok: true }, 'close-merge-queue-dashboard': { ok: true } });
  await screen.press('d');
  assert.match(await screen.frame(), /The queue's own dashboard, read only\./);
  assert.equal(link.callsOf('open-merge-queue-dashboard')[0]?.[0], 'p1');
  await screen.press('shift+tab');
  assert.match(await screen.frame(), /Nothing in the queue\./);
  assert.deepEqual(link.callsOf('close-merge-queue-dashboard'), [['d1']]);
});

test('the log of a rejected commit opens over the queue, and escape goes back', async (t) => {
  const items = [itemOf({ id: 'r1', title: 'Add login', state: 'rejected', failure: failureOf({ hasLog: true }) })];
  const { screen } = await show(t, stateOf({ items }), { 'read-merge-queue-log': { ok: true, text: 'assertion failed' } });
  await screen.press('return', 'return');
  const frame = await screen.frame();
  assert.match(frame, /Output of the check of Add login/);
  assert.match(frame, /assertion failed/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Merge queue of repo/);
});

test('a queue that is off is turned on, and its warnings stay over it', async (t) => {
  let enabled = false;
  const { screen, link } = await show(t, stateOf(), {
    'get-merge-queue': () => stateOf({ enabled }),
    'get-merge-queue-setup': setupOf(),
    'activate-merge-queue': () => {
      enabled = true;
      return { ok: true, repository: '/work/repo', warnings: ['The hooks were not installed.'] };
    },
  });
  assert.match(await screen.frame(), /Turn on the merge queue/);
  await screen.press('ctrl+s');
  const frame = await screen.frame();
  assert.match(frame, /The hooks were not installed\./);
  assert.match(frame, /Nothing in the queue\./);
  assert.equal(link.callsOf('activate-merge-queue').length, 1);
});

test('a commit with nothing to do says so', async (t) => {
  const { screen } = await show(t, stateOf({ items: [itemOf({ id: 'l1', title: 'Add login', state: 'landed' })] }));
  await screen.press('return');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'Nothing can be done with it now.');
});
