// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits of a queue by where they are, what Enter offers on one, and the output of its check.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';
import { succeeded, type Queue } from '../../../src/views/merge-queue/queue-data';
import { Entries, EntryLog } from '../../../src/views/merge-queue/queue-entries';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { choose } from '../gitlab/fixtures';
import { failureOf, itemOf, stateOf } from './fixtures';
import { idleChange } from '../../support/forges';

const ITEMS: QueueItem[] = [
  itemOf({ id: 'r1', title: 'Add login', state: 'rejected', sender: 'Builder', sessionId: 's1', since: Date.now() - 300_000, failure: failureOf({ failedTest: 'login works', files: ['a.ts', 'b.ts'], hasLog: true, retry: true }), fix: { sessionId: null, offered: true } }),
  itemOf({ id: 'r2', title: 'Rename it', state: 'rejected', failure: failureOf({ reason: 'conflict', summary: 'Both changed it' }), fix: { sessionId: 'f1', offered: false } }),
  itemOf({ id: 'v1', title: 'Speed up', state: 'verifying', sessionId: 's3' }),
  itemOf({ id: 'q1', title: 'Docs', blockedBy: 'r1' }),
  itemOf({ id: 'l1', title: 'Old one', state: 'landed' }),
];

interface Shown {
  readonly screen: Rendered;
  readonly acts: unknown[];
  readonly logs: string[];
}

async function show(t: TestContext, state: MergeQueueStateDto = stateOf({ items: ITEMS })): Promise<Shown> {
  const acts: unknown[] = [];
  const logs: string[] = [];
  const queue: Queue = {
    change: idleChange,
    act: (action) => {
      acts.push(action);
      return Promise.resolve(true);
    },
  };
  const screen = await renderInShell(<Entries projectId="p1" state={state} queue={queue} focused onLog={(item) => logs.push(item.id)} />, createHosts(createFakeLink(), 'merge-queue.queue', {}), { width: 200, height: 40 });
  t.after(() => screen.destroy());
  return { screen, acts, logs };
}

/** Opens the menu of the commit under the cursor and takes the entry at `at`. */
async function action(screen: Rendered, at: number): Promise<void> {
  await screen.press('return');
  await choose(screen, at);
}

test('an answer with an error is thrown, one without is given', () => {
  assert.deepEqual(succeeded({ error: '' }), { error: '' });
  assert.deepEqual(succeeded({ ok: true }), { ok: true });
  assert.throws(() => succeeded({ error: 'no queue' }), /no queue/);
});

test('the commits are listed by where they are, with why the one under the cursor was rejected', async (t) => {
  const state = stateOf({ items: ITEMS, check: { step: 'npm test', startedAt: null, entries: ['v1'], search: null } });
  const { screen } = await show(t, state);
  const frame = await screen.frame();
  const parts = [
    /Running "npm test" on 1 commit\./,
    /Rejected · Builder · 5m ago/,
    /Being checked · a session/,
    /Waiting · a session/,
    /Landed · a session/,
    /The check failed with this commit\./,
    /Failed test: login works/,
    /Files in conflict: a\.ts, b\.ts/,
    /Two tests failed/,
    /Retry runs this commit again/,
    /Nobody is dealing with it\./,
  ];
  for (const part of parts) assert.match(frame, part);
  await screen.press('down');
  const conflict = await screen.frame();
  assert.match(conflict, /conflicts with the target branch/);
  assert.match(conflict, /A fixer session is working on it\./);
  assert.doesNotMatch(conflict, /Failed test|Files in conflict/);
  await screen.press('down', 'down');
  assert.match(await screen.frame(), /Waits behind a rejected commit: Add login\./);
});

test('a rejected commit shows its log, gets a fixer, opens its session, is retried or withdrawn', async (t) => {
  const { screen, acts, logs } = await show(t);
  await action(screen, 0);
  assert.deepEqual(logs, ['r1']);
  await action(screen, 1);
  await action(screen, 2);
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { projectId: 'p1', sessionId: 's1' } });
  await action(screen, 3);
  await action(screen, 4);
  assert.match(await screen.frame(), /Take this commit out of the queue\?/);
  await screen.press('n');
  await action(screen, 4);
  await screen.press('y');
  assert.deepEqual(acts, [
    { op: 'start-fixer', entryId: 'r1' },
    { op: 'retry', entryId: 'r1' },
    { op: 'cancel', entryId: 'r1' },
  ]);
});

test('a commit with a fixer at work opens it', async (t) => {
  const { screen } = await show(t);
  await screen.press('down');
  await action(screen, 0);
  assert.deepEqual(screen.place().target, { projectId: 'p1', sessionId: 'f1' });
});

test('a commit being checked offers its session, a landed one nothing', async (t) => {
  const { screen } = await show(t);
  await screen.press('down', 'down', 'return');
  const checking = await screen.frame();
  assert.match(checking, /Open session/);
  assert.doesNotMatch(checking, /Withdraw|Retry|Show the log/);
  await screen.press('escape', 'down', 'down', 'return');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'Nothing can be done with it now.');
});

test('an empty queue says so', async (t) => {
  const { screen } = await show(t, stateOf());
  assert.match(await screen.frame(), /Nothing in the queue\./);
});

test('the output of a check is read, or says why not', async (t) => {
  for (const [answer, shown] of [
    [{ ok: true, text: 'boom' }, /boom/],
    [{ error: 'The log is gone.' }, /Error: The log is gone\./],
  ] as const) {
    const link = createFakeLink({ 'read-merge-queue-log': answer });
    const screen = await renderInShell(<EntryLog projectId="p1" item={itemOf({ id: 'r1', title: 'Add login' })} focused />, createHosts(link, 'merge-queue.queue', {}), { width: 80, height: 10 });
    t.after(() => screen.destroy());
    const frame = await screen.frame();
    assert.match(frame, /Output of the check of Add login/);
    assert.match(frame, shown);
    assert.deepEqual(link.callsOf('read-merge-queue-log'), [['p1', 'r1']]);
  }
});
