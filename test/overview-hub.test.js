// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a source of the Overview is read, for every widget, window and phone that shows it (src/main/overview/hub.ts): how
// long an answer holds, two who ask together, "Read again", a reader that fails or never answers, and the turns.
// The repositories it watches and what it tells of them are in overview-hub-watch.test.js.
const { afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const { heldReader, pass, settle, START, startHub } = require('../testing/overview-hub-rig');
const paths = require('../testing/paths');
const { SourceError } = require(paths.file('src/main/overview/reading'));

afterEach(() => mock.timers.reset());

const CHANGED = 'overview-source-changed';
/** A reader that answers at once with how many times it was read. */
function counter(about = {}) {
  const reader = { kind: 'heavy', events: [], count: 0, ...about };
  return Object.assign(reader, {
    read: async () => {
      reader.count += 1;
      return { value: reader.count };
    },
  });
}
const ready = (value, readAt = Date.now()) => ({ state: 'ready', value, readAt });
const stateOf = async (promise) => {
  await settle();
  return Promise.race([promise, Promise.resolve('waits')]);
};

test('a source this app does not know, and a project that is gone, are answers in words', async () => {
  const { hub, projects } = startHub({ a: counter() });
  assert.deepEqual(await hub.read('p1', 'z'), { state: 'missing', text: 'Update Axiboard on the computer to see this.' });
  assert.deepEqual(await hub.read('none', 'a'), { state: 'error', message: 'There is no such project.' });
  assert.deepEqual(await hub.read('p1', 'a'), ready(1));
  projects.delete('p1');
  assert.deepEqual(await hub.read('p1', 'a'), { state: 'error', message: 'There is no such project.' });
  projects.set('p1', { id: 'p1', name: 'One', root: '/work/one', folders: [] });
  assert.deepEqual(await hub.read('p1', 'a'), ready(2), 'nothing was kept of the one that was gone');
});

test('a source that is told of all the projects is read once for them, and hears of each', async () => {
  const reader = counter({ kind: 'now', events: ['plan-changed'], isOfAll: true });
  const { hub, projects, heard } = startHub({ a: reader, b: counter() });
  assert.deepEqual(await hub.read('*', 'a'), ready(1));
  assert.deepEqual(await hub.read('*', 'b'), { state: 'error', message: 'There is no such project.' });
  assert.deepEqual(await hub.read('*', 'a'), ready(2));
  hub.hear('plan-changed', ['p2']);
  assert.deepEqual(await heard(), [[CHANGED, '*', ['a']]]);
  projects.delete('p1');
  hub.hear('projects-changed', []);
  assert.deepEqual(await hub.read('*', 'a'), ready(3));
});

test('a hub whose projects cannot be read answers with the error', async () => {
  const { hub } = startHub(
    { a: counter() },
    {
      projectOf: () => {
        throw new Error('the database is busy');
      },
    },
  );
  assert.deepEqual(await hub.read('p1', 'a'), { state: 'error', message: 'the database is busy' });
});

test('an answer holds a minute, what its reader says, or not at all when it is quick', async () => {
  const readers = { quick: counter({ kind: 'now' }), heavy: counter(), network: counter({ kind: 'network' }), long: counter({ maxAge: 600_000 }) };
  const { hub } = startHub(readers);
  const readAll = async () => {
    for (const name of Object.keys(readers)) await hub.read('p1', name);
    return Object.values(readers).map(({ count }) => count);
  };
  assert.deepEqual(await readAll(), [1, 1, 1, 1]);
  await pass(59_000);
  assert.deepEqual(await readAll(), [2, 1, 1, 1]);
  await pass(1000);
  assert.deepEqual(await readAll(), [3, 2, 2, 1]);
  await pass(540_000);
  assert.deepEqual(await readAll(), [4, 3, 3, 2]);
  assert.deepEqual(await hub.read('p2', 'heavy'), ready(4), 'and what is held is of one project');
});

test('what was read before the clock went back, or of other folders, is read again', async () => {
  const reader = counter();
  const { hub, projects } = startHub({ a: reader });
  await hub.read('p1', 'a');
  mock.timers.setTime(START - 3_600_000);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 2);
  projects.set('p1', { ...projects.get('p1'), folders: [] });
  await hub.read('p1', 'a');
  assert.equal(reader.count, 3);
});

test('who asks while it is read waits for that read; after an event, all of them for one that follows', async () => {
  const reader = heldReader({ kind: 'now', events: ['plan-changed'] });
  const { hub, heard } = startHub({ a: reader });
  const first = hub.read('p1', 'a');
  const second = hub.read('p1', 'a');
  await settle();
  assert.equal(reader.reads.length, 1);
  hub.hear('plan-changed', ['p1']);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
  const third = hub.read('p1', 'a');
  const fourth = hub.read('p1', 'a');
  await settle();
  assert.equal(reader.reads.length, 1, 'two reads of a source never overlap');
  reader.reads[0].end({ value: 'before' });
  assert.deepEqual(
    [await first, await second].map(({ value }) => value),
    ['before', 'before'],
    'who asked before the event has its answer',
  );
  await settle();
  assert.equal(reader.reads.length, 2);
  reader.reads[1].end({ value: 'after' });
  assert.deepEqual(
    [await third, await fourth].map(({ value }) => value),
    ['after', 'after'],
  );
  assert.equal(reader.reads.length, 2);
});

test('an event during a read of a kind that is kept: the next who asks reads again', async () => {
  const reader = heldReader({ events: ['changed'] });
  const { hub } = startHub({ a: reader });
  const first = hub.read('p1', 'a');
  await settle();
  hub.hear('changed', ['p1']);
  reader.reads[0].end({ value: 1 });
  await first;
  const second = hub.read('p1', 'a');
  await settle();
  reader.reads[1].end({ value: 2 });
  assert.equal((await second).value, 2);
  assert.equal((await hub.read('p1', 'a')).value, 2, 'and that one is kept');
});

test('"Read again" reads again, not within 5 seconds of the last read, and tells the others', async () => {
  const reader = counter({ events: ['changed'] });
  const { hub, heard } = startHub({ a: reader });
  await hub.read('p1', 'a', { force: true });
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
  await pass(4000);
  await hub.read('p1', 'a', { force: true });
  assert.equal(reader.count, 1);
  assert.deepEqual(await heard(), [], 'nobody is told of what they have');
  await pass(1000);
  await hub.read('p1', 'a', { force: true });
  assert.equal(reader.count, 2);
  hub.hear('changed', ['p1']);
  await hub.read('p1', 'a', { force: true });
  assert.equal(reader.count, 3, 'an event made the last one old');
});

test('a read that began without it is followed by the forced one; a forced one is joined', async () => {
  const reader = heldReader({ kind: 'network', maxAge: 600_000 });
  const { hub } = startHub({ a: reader });
  const usual = hub.read('p1', 'a');
  await settle();
  const forced = [hub.read('p1', 'a', { force: true }), hub.read('p1', 'a', { force: true })];
  const joined = hub.read('p1', 'a');
  assert.equal(await stateOf(forced[0]), 'waits');
  assert.equal(reader.reads[0].tools.maxAge, 600_000);
  reader.reads[0].end({ value: 'kept by others' });
  assert.equal((await usual).value, 'kept by others');
  await settle();
  assert.equal(reader.reads.length, 2);
  assert.equal(reader.reads[1].tools.maxAge, 5000, 'what others kept is asked for only when it is of the last seconds');
  const late = hub.read('p1', 'a', { force: true });
  reader.reads[1].end({ value: 'new' });
  assert.deepEqual(
    (await Promise.all([...forced, joined, late])).map(({ value }) => value),
    ['new', 'new', 'new', 'new'],
  );
  assert.equal(reader.reads.length, 2);
  await pass(60_000);
  assert.equal((await hub.read('p1', 'a')).value, 'new');
});

test('a read that waits for its turn takes what is asked of it until it begins', async () => {
  const readers = { a: heldReader(), b: heldReader(), c: heldReader() };
  const { hub } = startHub(readers);
  const asked = [hub.read('p1', 'a'), hub.read('p1', 'b'), hub.read('p1', 'c'), hub.read('p1', 'c', { force: true })];
  await settle();
  assert.deepEqual(
    Object.values(readers).map(({ reads }) => reads.length),
    [1, 1, 0],
    'two heavy ones at a time',
  );
  readers.a.reads[0].end({ value: 'a' });
  await settle();
  assert.equal(readers.c.reads[0].tools.maxAge, 5000, 'the forced one is not lost');
  readers.b.reads[0].end({ value: 'b' });
  readers.c.reads[0].end({ value: 'c' });
  assert.deepEqual(
    (await Promise.all(asked)).map(({ value }) => value),
    ['a', 'b', 'c', 'c'],
  );
  assert.equal(readers.c.reads.length, 1);
});

test('the heavy ones of another project, and those that wait for work done elsewhere, take no turn', async () => {
  const readers = { a: heldReader(), b: heldReader(), space: heldReader({ isElsewhere: true }), net: heldReader({ kind: 'network' }) };
  const { hub } = startHub(readers);
  for (const name of Object.keys(readers)) void hub.read('p1', name);
  void hub.read('p2', 'a');
  await settle();
  assert.deepEqual(
    Object.values(readers).map(({ reads }) => reads.length),
    [2, 1, 1, 1],
  );
});

test('a reader that fails keeps what it gave, says why, and is tried again after a minute', async () => {
  const reader = heldReader({ maxAge: 600_000 });
  const { hub, warned } = startHub({ a: reader });
  const readWith = async (work) => {
    const asked = hub.read('p1', 'a');
    await settle();
    work(reader.reads.at(-1));
    return asked;
  };
  assert.deepEqual(await readWith(({ fail }) => fail(new Error('the disk is gone'))), { state: 'error', message: 'the disk is gone' });
  await pass(60_000);
  assert.deepEqual(await readWith(({ end }) => end({ value: 1 })), ready(1));
  const last = { value: 1, readAt: Date.now() };
  await pass(600_000);
  assert.deepEqual(await readWith(({ fail }) => fail(new Error('gone again'))), { state: 'error', message: 'gone again', last });
  await pass(59_000);
  assert.deepEqual(await hub.read('p1', 'a'), { state: 'error', message: 'gone again', last }, 'it is asked for once a minute at most');
  await pass(1000);
  assert.deepEqual(await readWith(({ fail }) => fail(new Error(''))), { state: 'error', message: 'It could not be read.', last });
  assert.deepEqual(warned, ['a of project p1: the disk is gone', 'a of project p1: gone again'], 'the log hears of it once, until it reads again');
});

test('a reader that throws before it reads anything is an error too', async () => {
  const { hub } = startHub({
    a: {
      kind: 'now',
      events: [],
      read: () => {
        throw new Error('no such column');
      },
    },
  });
  assert.deepEqual(await hub.read('p1', 'a'), { state: 'error', message: 'no such column' });
});

test('parts that failed are tried again within the minute, or when the first limit of requests ends', async () => {
  let failures = [new SourceError('one'), new SourceError('one'), new SourceError('limit', { resetAt: START + 20_000 })];
  let count = 0;
  const { hub, warned } = startHub({
    a: {
      kind: 'network',
      maxAge: 600_000,
      events: [],
      read: async () => {
        count += 1;
        return { value: count, failures };
      },
    },
  });
  await hub.read('p1', 'a');
  assert.deepEqual(warned, ['a of project p1: one; limit']);
  await pass(20_000);
  failures = [new SourceError('limit', { resetAt: START + 320_000 })];
  await hub.read('p1', 'a');
  assert.equal(count, 2);
  await pass(299_000);
  await hub.read('p1', 'a');
  assert.equal(count, 2, 'when the limit alone is why, it holds to its end');
  await pass(1000);
  await hub.read('p1', 'a');
  assert.equal(count, 3);
});

test('what is turned off, or not there, has nothing to keep; what nobody is signed in to has', async () => {
  const act = { label: 'Sign in', action: { op: 'sign-in', service: 'github' } };
  const answers = [{ value: 1 }, { missing: 'Sign in', isSignedOut: true, act }, null, { off: 'It is off' }, null, { value: 2 }, { missing: 'There is none' }, null];
  const { hub } = startHub({ a: { kind: 'now', events: [], read: async () => answers.shift() ?? Promise.reject(new Error('no')) } });
  const all = [];
  while (answers.length) all.push(await hub.read('p1', 'a'));
  assert.deepEqual(all, [ready(1), { state: 'missing', text: 'Sign in', act }, { state: 'error', message: 'no', last: { value: 1, readAt: START } }, { state: 'off', text: 'It is off' }, { state: 'error', message: 'no' }, ready(2), { state: 'missing', text: 'There is none' }, { state: 'error', message: 'no' }]);
});

test('a reader that never answers is an error at its time, gives its turn, and what it answers later is dropped', async () => {
  const readers = { quick: heldReader({ kind: 'now' }), a: heldReader(), b: heldReader(), c: heldReader() };
  const { hub } = startHub(readers, { ask: () => 'an answer' });
  const asked = Object.keys(readers).map((name) => hub.read('p1', name));
  await pass(15_000);
  assert.deepEqual(await stateOf(asked[0]), { state: 'error', message: 'It did not answer within 15 seconds.' });
  assert.equal(await stateOf(asked[1]), 'waits');
  await pass(45_000);
  assert.deepEqual(await stateOf(asked[1]), { state: 'error', message: 'It did not answer within 60 seconds.' });
  assert.equal(readers.c.reads.length, 1, 'the third has its turn');
  readers.a.reads[0].end({ value: 'late' });
  await assert.rejects(readers.a.reads[0].tools.ask('anything'), { message: 'It did not answer within 60 seconds.' });
  readers.c.reads[0].end({ value: 'c' });
  assert.deepEqual(await asked[3], ready('c'));
  assert.equal((await hub.read('p1', 'a')).message, 'It did not answer within 60 seconds.');
});

test('a service is asked 8 things at once for all the projects, and one that hangs gives its place back', async () => {
  const asked = [];
  const reader = (channel) => ({ kind: 'network', events: [], read: async (_project, { ask }) => ({ value: await Promise.all(Array.from({ length: 6 }, () => ask(channel))) }) });
  const { hub } = startHub(
    { hub: reader('get-pull-requests'), lab: reader('get-gitlab-merge-requests') },
    {
      ask: (channel) =>
        new Promise((resolve) => {
          asked.push({ channel, resolve });
        }),
    },
  );
  const ofService = (prefix) => asked.filter(({ channel }) => channel.startsWith(prefix));
  const [one, two] = ['p1', 'p2'].map((id) => hub.read(id, 'hub'));
  await settle();
  assert.equal(ofService('get-pull').length, 8);
  void hub.read('p1', 'lab');
  await settle();
  assert.equal(ofService('get-gitlab-').length, 6, 'one service leaves the other its places');
  ofService('get-pull')[0].resolve('ok');
  await settle();
  assert.equal(ofService('get-pull').length, 9);
  await pass(60_000);
  assert.deepEqual([(await one).state, (await two).state], ['error', 'error']);
  assert.equal(ofService('get-pull').length, 9, 'what still waited when its time was up asks nothing');
  await pass(60_000);
  void hub.read('p2', 'hub');
  await settle();
  assert.equal(ofService('get-pull').length, 15, 'and those that never answered have given their places back');
});

test('a project that goes while its read waits for its turn is not read, and nothing is told of it', async () => {
  const readers = { a: heldReader({ events: ['changed'] }), b: heldReader(), c: heldReader() };
  const { hub, heard, warned, projects } = startHub(readers);
  const asked = [hub.read('p1', 'a', { force: true }), hub.read('p1', 'b'), hub.read('p1', 'c')];
  await settle();
  hub.hear('changed', ['p1']);
  projects.delete('p1');
  hub.hear('projects-changed', []);
  hub.forget('p1');
  readers.a.reads[0].fail(new Error('its folder is gone'));
  readers.b.reads[0].end({ value: 'b' });
  assert.deepEqual(
    (await Promise.all(asked)).map(({ state }) => state),
    ['error', 'ready', 'error'],
  );
  assert.equal((await asked[2]).message, 'There is no such project.');
  assert.equal(readers.c.reads.length, 0);
  assert.deepEqual(await heard(), []);
  assert.deepEqual(warned, []);
});

test('a first read that takes long gives what it has so far, and tells when the rest is there', async () => {
  const reader = heldReader({ kind: 'network' });
  const { hub, heard } = startHub({ a: reader });
  const asked = hub.read('p1', 'a');
  await settle();
  reader.reads[0].tools.soFar({ parts: 1 });
  assert.deepEqual(await asked, ready({ parts: 1 }));
  assert.deepEqual(await hub.read('p1', 'a'), ready({ parts: 1 }), 'who asks meanwhile has the same');
  assert.deepEqual(await heard(), []);
  reader.reads[0].end({ value: { parts: 2 } });
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
  assert.deepEqual((await hub.read('p1', 'a')).value, { parts: 2 });
  await pass(60_000);
  const again = hub.read('p1', 'a');
  await settle();
  reader.reads[1].tools.soFar({ parts: 1 });
  assert.equal(await stateOf(again), 'waits', 'where there is an earlier value, that stays in sight');
  reader.reads[1].end({ value: { parts: 3 } });
  assert.deepEqual((await again).value, { parts: 3 });
});
