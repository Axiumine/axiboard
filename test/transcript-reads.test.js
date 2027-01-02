// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// transcript-reads.ts, the main thread's side of the transcript worker, against a fake worker thread: what it asks, what
// it does with the answers, a worker that fails or does not answer, reads that are one read, and the worker let go.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const workerThreads = require('node:worker_threads');

const { createTranscriptReads } = require(srcPaths.file('transcript-reads'));

class FakeWorker extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    this.posted = [];
    this.terminated = false;
    this.refused = null;
    FakeWorker.instances.push(this);
  }
  postMessage(message) {
    if (this.refused) throw this.refused;
    this.posted.push(message);
  }
  ref() {
    this.unrefed = false;
  }
  unref() {
    this.unrefed = true;
  }
  terminate() {
    this.terminated = true;
    return Promise.resolve(0);
  }
  /** The worker answers the read it was asked. */
  answer(result, index = this.posted.length - 1) {
    this.emit('message', { id: this.posted[index].id, result });
  }
  fail(error, index = this.posted.length - 1) {
    this.emit('message', { id: this.posted[index].id, error });
  }
}

function setup(t, options = {}) {
  FakeWorker.instances = [];
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  const reads = createTranscriptReads(options);
  t.after(() => {
    reads.close();
    workerThreads.Worker = real;
  });
  return { reads, worker: (n = 0) => FakeWorker.instances[n] };
}

const row = { runtime: 'claude', sessionId: 's1', folder: '-work-app', sessionFile: '/work/s1.jsonl' };

test("each read is a message to the worker with the read, the session's row and what it needs, and its answer is the result", async (t) => {
  const { reads, worker } = setup(t);
  const since = reads.since(row, 12);
  assert.equal(worker().file.endsWith('read-conversation.ts') || worker().file.endsWith('read-conversation.js'), true);
  assert.equal(worker().unrefed, false, 'a read that waits keeps the program running');
  assert.deepEqual(worker().posted, [{ id: 1, op: 'since', row, cursor: 12 }]);
  worker().answer({ entries: [], cursor: 12, reset: false });
  assert.deepEqual(await since, { entries: [], cursor: 12, reset: false });
  assert.equal(worker().unrefed, true, 'a worker with nothing to read does not');

  const asked = [
    [reads.entries(row), { op: 'entries', row }, ['e']],
    [reads.tail(row, 30), { op: 'tail', row, count: 30 }, { entries: [], before: 0, earlier: 0, cursor: 5 }],
    [reads.end(row, 30), { op: 'end', row, count: 30 }, { entries: [], cursor: 5, messages: 0 }],
    [reads.place(row, { cursor: 5, shown: 3, messages: 2 }), { op: 'place', row, cursor: 5, shown: 3, messages: 2 }, { before: 7, earlier: 4 }],
    [reads.before(row, 40, 10), { op: 'before', row, before: 40, count: 10 }, { entries: [], before: 0, earlier: 0 }],
    [reads.lastAssistant(row), { op: 'lastAssistant', row }, { text: 'hi', truncated: false }],
    [reads.recent(row, 50), { op: 'recent', row, messages: 50 }, { entries: [], complete: true }],
    [reads.contextUsage(row), { op: 'contextUsage', row }, { tokens: 1, window: null }],
    [reads.openQuestion(row, 5, '1:2'), { op: 'openQuestion', row, since: 5, stamp: '1:2' }, { stamp: '1:2' }],
    [reads.pendingCalls(row), { op: 'pendingCalls', row }, [{ id: 'c1', name: 'Bash' }]],
  ];
  assert.equal(FakeWorker.instances.length, 1, 'one worker serves every read');
  asked.forEach(([, request], i) => assert.deepEqual(worker().posted[i + 1], { id: i + 2, ...request }));
  for (const [i, [promise, , result]] of asked.entries()) {
    worker().answer(result, i + 1);
    assert.deepEqual(await promise, result);
  }
});

test('the size of an answer goes to the worker with the read, and a read with another size is another read', async (t) => {
  const { reads, worker } = setup(t);
  const window = reads.tail(row, 500);
  const device = reads.tail(row, 500, 4096);
  const others = [reads.since(row, 12, 4096), reads.before(row, 40, 10, 4096)];
  assert.deepEqual(worker().posted, [
    { id: 1, op: 'tail', row, count: 500 },
    { id: 2, op: 'tail', row, count: 500, maxBytes: 4096 },
    { id: 3, op: 'since', row, cursor: 12, maxBytes: 4096 },
    { id: 4, op: 'before', row, before: 40, count: 10, maxBytes: 4096 },
  ]);
  worker().answer({ before: 0 }, 0);
  worker().answer({ before: 9 }, 1);
  assert.deepEqual([await window, await device], [{ before: 0 }, { before: 9 }]);
  worker().answer({}, 2);
  worker().answer({}, 3);
  await Promise.all(others);
});

test('only what the worker needs of a cached row goes to it, not the text of the session', async (t) => {
  const { reads, worker } = setup(t);
  const cached = { ...row, projectPath: '/work/app', summary: 'Fix the bug', textContent: 'x'.repeat(100000), headTexts: '[]', tailTexts: '[]', fileMtime: 'a' };
  const first = reads.lastAssistant(cached);
  assert.deepEqual(worker().posted[0], { id: 1, op: 'lastAssistant', row });
  assert.equal(reads.lastAssistant({ ...cached, textContent: 'another' }), first, 'the text does not make it another read');
  worker().answer({ text: 'a', truncated: false });
  await first;
  const bare = reads.lastAssistant({ runtime: 'opencode', sessionId: 'ses_1' });
  assert.deepEqual(worker().posted[1], { id: 2, op: 'lastAssistant', row: { runtime: 'opencode', sessionId: 'ses_1', folder: undefined, sessionFile: undefined } });
  worker().answer({ text: 'b', truncated: false });
  await bare;
});

test('an error the worker answers rejects its read with that message, and the other reads go on', async (t) => {
  const { reads, worker } = setup(t);
  const failing = reads.entries(row);
  const fine = reads.lastAssistant(row);
  worker().emit('message', { id: 1, error: "ENOENT: no such file or directory, open '/x'", code: 'ENOENT' });
  worker().answer({ text: 'ok', truncated: false }, 1);
  await assert.rejects(failing, (err) => err instanceof Error && err.message === "ENOENT: no such file or directory, open '/x'" && err.code === 'ENOENT');
  assert.deepEqual(await fine, { text: 'ok', truncated: false });
  const plain = reads.lastAssistant({ ...row, sessionId: 's9' });
  worker().fail('no code on this one', 2);
  await assert.rejects(plain, (err) => err.message === 'no code on this one' && !('code' in err));
  worker().emit('message', { id: 99, result: 'nobody asked' });
  assert.equal(FakeWorker.instances.length, 1);
});

test('a read asked again while it runs is the same read; once it is answered, the next one is new', async (t) => {
  const { reads, worker } = setup(t);
  const first = reads.tail(row, 30);
  assert.equal(reads.tail({ ...row }, 30), first, 'the same session, the same read');
  const other = reads.tail(row, 31);
  const another = reads.tail({ ...row, sessionId: 's2' }, 30);
  assert.notEqual(other, first);
  assert.notEqual(another, first);
  assert.equal(worker().posted.length, 3);
  worker().answer({ entries: [1] }, 0);
  assert.deepEqual(await first, { entries: [1] });
  const again = reads.tail(row, 30);
  assert.notEqual(again, first);
  assert.equal(worker().posted.length, 4);
  worker().fail('gone', 3);
  await assert.rejects(again, /gone/);
  const afterFailure = reads.tail(row, 30);
  assert.notEqual(afterFailure, again, 'a read that failed is not kept');
  worker().answer({}, 1);
  worker().answer({}, 2);
  worker().answer({}, 4);
  await Promise.all([other, another, afterFailure]);
});

test('a worker that does not answer in time fails its read, and the next read gets a new worker', async (t) => {
  const { reads, worker } = setup(t, { timeoutMs: 30 });
  const slow = reads.entries(row);
  await assert.rejects(slow, /Reading the transcript took too long/);
  assert.equal(worker().terminated, true);
  worker().emit('message', { id: 1, result: 'late' });
  worker().emit('exit', 1);
  const next = reads.lastAssistant(row);
  assert.equal(FakeWorker.instances.length, 2);
  worker(1).answer({ text: 'fresh', truncated: false });
  assert.deepEqual(await next, { text: 'fresh', truncated: false });
});

test('the reads that wait on a worker that is stopped fail with it, and a worker that answered in time is not touched', async (t) => {
  const { reads, worker } = setup(t, { timeoutMs: 40 });
  const quick = reads.lastAssistant(row);
  worker().answer({ text: 'quick', truncated: false });
  assert.deepEqual(await quick, { text: 'quick', truncated: false });
  await sleep(60);
  assert.equal(worker().terminated, false, 'what was answered is not watched any more');
  const stuck = reads.entries(row);
  const bystander = reads.tail(row, 5);
  await assert.rejects(stuck, /took too long/);
  await assert.rejects(bystander, /The transcript reader was stopped/);
});

test('a worker that fails or ends fails what waits for it, and is not used again', async (t) => {
  const { reads, worker } = setup(t);
  const crashed = reads.entries(row);
  worker().emit('error', new Error('out of memory'));
  await assert.rejects(crashed, /out of memory/);
  assert.equal(worker().terminated, true);
  const ended = reads.entries(row);
  assert.equal(FakeWorker.instances.length, 2);
  worker(1).emit('exit', 3);
  await assert.rejects(ended, /The transcript reader stopped \(3\)/);
  worker(1).emit('error', new Error('after the end'));
  worker(1).emit('message', { id: 2, result: 'ghost' });
  const third = reads.recent(row, 5);
  worker(2).answer({ entries: [], complete: true });
  assert.deepEqual(await third, { entries: [], complete: true });
});

test('a message that cannot be posted fails its read at once, and leaves nothing waiting', async (t) => {
  const { reads, worker } = setup(t, { timeoutMs: 20 });
  const first = reads.entries(row);
  worker().answer([]);
  await first;
  worker().refused = new Error('could not be cloned');
  await assert.rejects(reads.entries(row), /could not be cloned/);
  await sleep(50);
  assert.equal(worker().terminated, false, 'no timer is left to stop the worker');
});

test('with nothing to read the worker is let go after a while, and a read before then keeps it', async (t) => {
  const { reads, worker } = setup(t, { idleMs: 60 });
  const first = reads.lastAssistant(row);
  worker().answer({ text: 'a', truncated: false });
  await first;
  await sleep(35);
  const second = reads.lastAssistant({ ...row, sessionId: 's2' });
  await sleep(45);
  assert.equal(worker().terminated, false, 'a read in between starts the wait again');
  worker().answer({ text: 'b', truncated: false });
  await second;
  await sleep(110);
  assert.equal(worker().terminated, true);
  const third = reads.lastAssistant(row);
  assert.equal(FakeWorker.instances.length, 2, 'the next read starts a new worker');
  worker(1).answer({ text: 'c', truncated: false });
  assert.deepEqual(await third, { text: 'c', truncated: false });
});

test('the last messages come from the end of the transcript, with more of it asked for until there are enough', async (t) => {
  const { reads, worker } = setup(t);
  const fold = (entries, count) => entries.slice(-count);
  const found = reads.lastMessages(row, 2, fold);
  // 2 wanted, and 4 more for what the window cuts: 6 messages from the first window, 24 from the next.
  assert.deepEqual(worker().posted[0], { id: 1, op: 'recent', row, messages: 6 });
  worker().answer({ entries: ['a', 'b', 'c'], complete: false });
  await sleep(0);
  assert.deepEqual(worker().posted[1], { id: 2, op: 'recent', row, messages: 24 });
  worker().answer({ entries: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], complete: false });
  assert.deepEqual(await found, ['f', 'g'], 'the last two of the six that were asked for');

  const short = reads.lastMessages(row, 5, fold);
  worker().answer({ entries: ['a', 'b'], complete: true }, 2);
  assert.deepEqual(await short, ['a', 'b'], 'a transcript with fewer messages than wanted is all there is');

  const none = reads.lastMessages(row, 0, fold);
  worker().answer({ entries: ['a', 'b', 'c', 'd', 'e', 'f'], complete: false }, 3);
  assert.deepEqual(await none, [], 'none are wanted');
  const failing = reads.lastMessages(row, 1, fold);
  worker().fail('unreadable', 4);
  await assert.rejects(failing, /unreadable/);
});

test('closing ends the worker, fails what waits for it, and does nothing when there is none', async (t) => {
  const { reads, worker } = setup(t);
  reads.close();
  assert.equal(FakeWorker.instances.length, 0);
  const waiting = reads.entries(row);
  reads.close();
  assert.equal(worker().terminated, true);
  await assert.rejects(waiting, /The transcript reader was closed/);
  const next = reads.entries(row);
  assert.equal(FakeWorker.instances.length, 2, 'a read after closing starts a new worker');
  worker(1).answer([]);
  assert.deepEqual(await next, []);
});

test('an action is a read of the transcript it is in, with the call to find there', async (t) => {
  const { reads, worker } = setup(t);
  const read = reads.action(row, { path: '/work/s1/subagents/agent-a.jsonl', callId: 'toolu_1' });
  assert.deepEqual(worker().posted, [{ id: 1, op: 'action', row, action: { path: '/work/s1/subagents/agent-a.jsonl', callId: 'toolu_1' } }]);
  worker().answer({ input: '{}', output: 'done' });
  assert.deepEqual(await read, { input: '{}', output: 'done' });
});
