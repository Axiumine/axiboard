// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the merge queue (shared/src/overview/widgets/queue.ts): how it goes, what it rejected and what can be
// done about it, and what landed.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { headline } = require('../shared/src/merge-queue-text');
const { DAY, HOUR, MINUTE, NOW, queueItem, queueOf, rowsOf, viewIn, wrongStates } = require('../testing/overview-rig');

const QUEUE = { op: 'open-tab', tab: 'queue' };
const TODAY = NOW + 9 * HOUR;
const queueIn = (items, rest) => viewIn('queue', { queue: queueOf(items, rest) });
const failure = (reason, rest = {}) => ({ reason, summary: '', gate: null, failedTest: null, files: [], hasLog: false, retry: true, ...rest });

test('all of them say when they are being read, off or failed, and while the queue is not followed yet', () => {
  const queue = queueOf([queueItem('b', 'rejected'), queueItem('c', 'landed')]);
  for (const id of ['queue', 'rejected', 'landed']) {
    assert.deepEqual(wrongStates(id, { queue }), []);
    assert.deepEqual(viewIn(id, { queue: queueOf([], { target: null }) }), { state: 'loading' });
  }
});

test('with nothing in it each says so; a queue that landed something today is not told as empty', () => {
  assert.deepEqual(queueIn([]), { state: 'empty', text: 'The queue is empty' });
  assert.deepEqual(viewIn('rejected', { queue: queueOf([queueItem('a', 'queued')]) }), { state: 'empty', text: 'No rejected commits' });
  assert.deepEqual(viewIn('landed', { queue: queueOf([queueItem('a', 'queued')]) }), { state: 'empty', text: 'Nothing landed yet' });
  assert.equal(queueIn([queueItem('a', 'landed')]).state, 'empty', 'one that landed another day');
  assert.equal(queueIn([], { landedToday: { count: 2, until: TODAY } }).state, 'ready');
  // After the midnight of the computer it was yesterday.
  assert.equal(queueIn([], { landedToday: { count: 2, until: NOW } }).state, 'empty');
  assert.equal(queueIn([], { paused: true }).count, 'paused');
});

test('the queue tells its numbers, and under them the commits that are to land', () => {
  const source = queueOf([queueItem('w', 'queued', { branch: 'fix-cart', since: null }), queueItem('n', 'queued', { sender: 'tests' }), queueItem('v', 'verifying', { sessionId: 's1', sender: 'x' }), queueItem('u', 'verifying', { sessionId: 's2' }), queueItem('r', 'rejected')], {
    titles: { s1: 'Fix the cart' },
    landedToday: { count: 12, isLeast: true, until: TODAY },
  });
  const view = viewIn('queue', { queue: source });
  const { figures, rows, ...body } = view.body;
  assert.deepEqual(body, { kind: 'rows', keepsFigures: true });
  assert.deepEqual(figures, [
    { key: 'verifying', value: '2', label: 'being checked', hint: 'Commit v, Commit u', tone: 'busy', open: QUEUE },
    { key: 'queued', value: '2', label: 'waiting', hint: 'Commit w, Commit n', open: QUEUE },
    { key: 'rejected', value: '1', label: 'rejected', hint: 'Commit r', tone: 'bad', isFirst: true, open: QUEUE },
    { key: 'landed', value: '12+', label: 'landed today', tone: 'good', open: QUEUE },
  ]);
  assert.deepEqual(rows, [
    { key: 'v', icon: 'play', tone: 'busy', text: 'Commit v · Fix the cart', state: 'being checked · 1h', open: QUEUE },
    { key: 'u', icon: 'play', tone: 'busy', text: 'Commit u', state: 'being checked · 1h', open: QUEUE },
    { key: 'w', icon: 'clock', text: 'Commit w · fix-cart', state: 'waiting', open: QUEUE },
    { key: 'n', icon: 'clock', text: 'Commit n · tests', state: 'waiting · 1h', open: QUEUE },
  ]);
  assert.deepEqual([view.count, view.note], ['lands on main', headline(source)]);
  assert.deepEqual(queueIn([queueItem('r', 'rejected')]).body.kind, 'figures');
  assert.deepEqual(
    queueIn([queueItem('r', 'rejected')]).body.figures.map(({ value, tone, isFirst }) => [value, tone, isFirst]),
    [
      ['0', undefined, undefined],
      ['0', undefined, undefined],
      ['1', 'bad', true],
      ['0', undefined, undefined],
    ],
  );
});

test('what keeps the commits from landing is beside the title, and a problem has its line for itself', () => {
  const heldBy = (rest) => queueIn([queueItem('a', 'queued')], rest).count;
  assert.deepEqual([heldBy({ paused: true, drain: 'stopped' }), heldBy({ drain: 'retrying' }), heldBy({ drain: 'awaiting-approval' }), heldBy({ drain: 'stopped' }), heldBy({ problem: 'No git.' }), heldBy({ drain: 'running' })], ['paused', 'tries again', 'waits for your yes', 'stopped', 'stopped', 'lands on main']);
  const view = queueIn([queueItem('a', 'queued')], { problem: 'No git.' });
  assert.deepEqual([view.body.kind, view.note], ['figures', 'No git.']);
});

test('a rejected commit says why, who deals with it, and has the buttons the queue allows', () => {
  const rowIn = (rest) => rowsOf(viewIn('rejected', { queue: queueOf([queueItem('a', 'rejected', rest)]) }))[0];
  const retry = { label: 'Retry', action: { op: 'queue', do: 'retry', entryId: 'a' } };
  const row = { key: 'a', icon: 'cross', tone: 'bad', text: 'Commit a', lines: 2, meta: '1h', open: QUEUE };
  for (const [rest, detail, buttons] of [
    [{}, undefined, []],
    [{ failure: failure('check-failed', { failedTest: 'cart adds tea' }) }, 'The check failed with this commit. Failed test: cart adds tea.', [retry]],
    [{ failure: failure('conflict', { files: ['a.ts', 'b.ts'] }), fix: { sessionId: null, offered: true } }, 'This commit conflicts with the target branch. Nobody is dealing with it. Files in conflict: a.ts, b.ts.', [retry, { label: 'Fixer', action: { op: 'queue', do: 'start-fixer', entryId: 'a' } }]],
    [{ failure: failure('timeout', { retry: false }), fix: { sessionId: 's9', offered: true } }, 'The check took too long with this commit. A fixer session is working on it. It cannot be retried any more: its time has passed.', [{ label: 'Open fixer', action: { op: 'open-session', id: 's9' } }]],
    [{ failure: failure('unknown', { retry: false }), fix: { sessionId: null, offered: false } }, 'The queue did not accept this commit, and gave no reason. Nobody is dealing with it. It cannot be retried any more: its time has passed.', []],
  ])
    assert.deepEqual(rowIn(rest), { ...row, ...(detail && { detail }), buttons });
  assert.equal(viewIn('rejected', { queue: queueOf([queueItem('a', 'rejected'), queueItem('b', 'rejected')]) }).count, '2');
});

test('what landed stands the last first, and more may have landed today than are listed', () => {
  const items = [queueItem('a', 'landed', { since: NOW - DAY }), queueItem('b', 'landed', { since: NOW - MINUTE, sessionId: 's1' }), queueItem('c', 'landed', { since: NOW - MINUTE, sender: 'tests' })];
  const landedIn = (rest) => viewIn('landed', { queue: queueOf(items, rest) });
  const view = landedIn({ titles: { s1: 'Fix the cart' }, landedToday: { count: 14, until: TODAY } });
  const row = (id, meta, detail) => ({ key: id, icon: 'merge', tone: 'good', text: `Commit ${id}`, ...(detail && { detail }), meta, open: QUEUE });
  assert.deepEqual(rowsOf(view), [row('c', '1m', 'tests'), row('b', '1m', 'Fix the cart'), row('a', '1d')]);
  assert.deepEqual([view.count, view.total], ['14 today', 14]);
  assert.deepEqual([landedIn({}).count, landedIn({}).total], ['0 today', 3], 'an older computer does not count them');
});
