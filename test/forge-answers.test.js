// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands between the channels of GitHub and GitLab and who asks them (src/main/forge-answers.ts): the lists kept a
// minute for who can do with one that old, the remote the user chose, and what a change made through the app forgets.
const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { fakeIpc } = require('../testing/fake-ipc');
const paths = require('../testing/paths');

const { connectForgeAnswers, forgeIpc } = require(paths.file('src/main/forge-answers'));

const FRESH = { maxAge: 60_000 };
/** Each test has a day of its own: what is kept is of the module. */
let day = 0;
beforeEach(() => {
  day += 1;
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, day) });
});
afterEach(() => {
  mock.timers.reset();
  connectForgeAnswers(null);
});

/** The channels with a service that counts its questions; `answer` may be changed on the way. */
function rig({ chosen = null, answer = (n) => ({ ok: true, items: [], n }) } = {}) {
  const ipc = fakeIpc();
  const log = { asked: [], edited: [], chosenFor: [] };
  const made = { ...log, answer };
  const chosenRemote = (...where) => {
    log.chosenFor.push(where);
    return chosen;
  };
  connectForgeAnswers({
    chosenRemote,
    edited: (...args) => {
      log.edited.push(args);
    },
  });
  const through = forgeIpc(ipc.ipcMain);
  for (const channel of ['get-pull-requests', 'get-issues', 'get-gitlab-issues', 'get-gitlab-merge-requests', 'get-pull-request', 'get-overlapping-pulls', 'edit-pull-request', 'run-pull-request-action']) {
    through.handle(channel, (_event, ...args) => {
      log.asked.push([channel, ...args]);
      return made.answer(log.asked.length);
    });
  }
  const ask = (opts, channel = 'get-pull-requests') => ipc.invoke(channel, 'p1', '/w/app', opts);
  return { ...ipc, through, log, made, ask };
}

test('an answer of less than a minute does for who says so, and for nobody else', async () => {
  const { ask, log } = rig();
  const first = await ask(FRESH);
  assert.equal(await ask(FRESH), first);
  assert.deepEqual(log.asked, [['get-pull-requests', 'p1', '/w/app', {}]], 'the service never sees how old an answer may be');
  mock.timers.tick(5000);
  assert.equal((await ask({ maxAge: 5000 })).n, 2, 'one as old as the limit does not do');
  assert.equal((await ask(undefined)).n, 3, 'who says nothing asks the service');
  assert.equal((await ask(FRESH)).n, 3, 'and what it hears is there for the others');
  mock.timers.tick(59_999);
  assert.equal((await ask({ maxAge: 3_600_000 })).n, 3);
  mock.timers.tick(1);
  assert.equal((await ask({ maxAge: 3_600_000 })).n, 4, 'a minute is the most, whatever is asked');
  mock.timers.setTime(Date.now() - 3_600_000);
  assert.equal((await ask(FRESH)).n, 5, 'the clock went back');
});

test('two that ask together wait for one answer, also one that is still on its way', async () => {
  let finish;
  const { ask, log } = rig({
    answer: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const both = [ask(FRESH), ask(FRESH)];
  finish({ ok: true, items: [1] });
  assert.deepEqual(await Promise.all(both), [
    { ok: true, items: [1] },
    { ok: true, items: [1] },
  ]);
  assert.equal(log.asked.length, 1);
});

test('an answer that failed is not kept, whether it says so or throws', async () => {
  const { ask, log, made } = rig();
  for (const bad of [{ error: 'gh: HTTP 502', code: 'gh-failed' }, { ok: false }, null, 'text']) {
    made.answer = () => bad;
    assert.equal(await ask(FRESH), bad);
    await ask(FRESH);
  }
  assert.equal(log.asked.length, 8);
  made.answer = async () => {
    throw new Error('boom');
  };
  await assert.rejects(ask(FRESH), /boom/);
  await assert.rejects(ask(FRESH), /boom/);
  assert.equal(log.asked.length, 10);
});

test('what may be left out counts as said, and anything else is another question', async () => {
  const { ask, log } = rig();
  await ask(FRESH);
  for (const same of [{ page: 1 }, { perPage: 25 }, { query: '' }, { query: null, workflow: undefined }]) await ask({ ...same, ...FRESH });
  assert.equal(log.asked.length, 1);
  for (const other of [{ page: 2 }, { perPage: 40 }, { query: 'label:bug' }, { page: 2, query: 'label:bug' }]) await ask({ ...other, ...FRESH });
  await ask({ query: 'label:bug', page: 2, ...FRESH });
  assert.equal(log.asked.length, 5, 'in whatever order they are said');
  // A phone names the state of GitLab's issues alone, a window the whole filter.
  await ask({ filter: { state: 'opened' }, ...FRESH }, 'get-gitlab-issues');
  await ask({ filter: {}, page: 1, ...FRESH }, 'get-gitlab-issues');
  assert.equal(log.asked.length, 6);
  await ask({ filter: { state: 'closed' }, ...FRESH }, 'get-gitlab-issues');
  assert.equal(log.asked.length, 7);
});

test('the answer of the usual remote does for who names that remote', async () => {
  const { ask, log } = rig({ answer: () => ({ ok: true, items: [], remote: 'origin' }) });
  await ask(FRESH);
  await ask({ remote: 'origin', ...FRESH });
  assert.equal(log.asked.length, 1);
  await ask({ remote: 'fork', ...FRESH });
  assert.equal(log.asked.length, 2);
});

test('the remote the user chose is given to who names none, by the service of the channel', async () => {
  const { ask, log } = rig({ chosen: 'upstream' });
  const given = { remote: 'fork' };
  await ask(undefined);
  await ask(given);
  await ask({ page: 2 }, 'get-gitlab-merge-requests');
  await ask({ forge: 'gitlab', number: 4 }, 'get-overlapping-pulls');
  await ask('not options', 'get-pull-request');
  assert.deepEqual(
    log.asked.map(([, , , opts]) => opts),
    [{ remote: 'upstream' }, given, { page: 2, remote: 'upstream' }, { forge: 'gitlab', number: 4, remote: 'upstream' }, { remote: 'upstream' }],
  );
  assert.equal(log.asked[1][3], given, 'as it was given, when nothing in it changed');
  assert.deepEqual(
    log.chosenFor.map(([, service]) => service),
    ['github', 'gitlab', 'gitlab', 'github'],
  );
});

test('a question that no list shows, and one that names no folder, go through as they are', async () => {
  const { ask, log, invoke, through, handlers } = rig({ chosen: 'upstream' });
  await ask(FRESH, 'get-pull-request');
  await ask(FRESH, 'get-pull-request');
  assert.equal(log.asked.length, 2);
  await invoke('get-pull-requests', null, '/w/app', FRESH);
  await invoke('get-pull-requests', 'p1');
  assert.deepEqual(log.asked.slice(2), [
    ['get-pull-requests', null, '/w/app', FRESH],
    ['get-pull-requests', 'p1'],
  ]);
  through.on('an-event', () => 'heard');
  assert.ok(handlers.has('get-pull-requests'));
});

test('a change through the app forgets the lists, before and after it, and is told even when it fails', async () => {
  const { ask, log, made } = rig();
  await ask(FRESH);
  let meanwhile;
  made.answer = (n) => {
    if (n === 2) meanwhile = ask(FRESH);
    return { ok: true, n };
  };
  await ask({ kind: 'merge', number: 4 }, 'edit-pull-request');
  assert.equal((await meanwhile).n, 3, 'what is asked while it is made asks the service');
  assert.deepEqual(log.edited, [['edit-pull-request', 'p1']]);
  assert.equal((await ask(FRESH)).n, 4, 'and is forgotten too');
  made.answer = () => {
    throw new Error('refused');
  };
  await assert.rejects(ask({ number: 4 }, 'run-pull-request-action'), /refused/);
  made.answer = (n) => ({ ok: true, n });
  assert.deepEqual(log.edited.at(-1), ['run-pull-request-action', 'p1']);
  assert.equal((await ask(FRESH)).n, 6);
});

test('an answer that was on its way when a change was made is given to who waits for it, and to nobody after', async () => {
  const { ask, log, made } = rig();
  let finish;
  made.answer = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const waiting = ask(FRESH);
  made.answer = () => ({ ok: true, remote: 'origin', n: 'new' });
  await ask({ kind: 'merge' }, 'edit-pull-request');
  finish({ ok: true, remote: 'origin', n: 'old' });
  assert.equal((await waiting).n, 'old');
  assert.equal((await ask({ remote: 'origin', ...FRESH })).n, 'new');
  assert.equal(log.asked.length, 3);
});

test('a change that no list shows forgets nothing and is not told', async () => {
  const { ask, log } = rig();
  await ask(FRESH);
  const quiet = ['viewed', 'unviewed', 'react', 'unreact', 'resolve', 'unresolve', 'comment-add', 'note-edit', 'thread-reply', 'reply'];
  for (const kind of quiet) await ask({ kind }, 'edit-pull-request');
  await ask(FRESH);
  assert.equal(log.asked.length, 1 + quiet.length);
  assert.deepEqual(log.edited, []);
  for (const kind of ['review', 'commented', undefined]) await ask({ kind }, 'edit-pull-request');
  assert.equal(log.edited.length, 3);
});

test('before the Overview is there the channels answer all the same', async () => {
  const { ask, log } = rig();
  connectForgeAnswers(null);
  assert.equal((await ask(FRESH)).n, 1);
  assert.equal((await ask({ kind: 'merge' }, 'edit-pull-request')).n, 2);
  assert.deepEqual(log.edited, []);
});
